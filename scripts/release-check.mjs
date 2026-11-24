#!/usr/bin/env node
/**
 * M3 发布物校验：校验一个 pack 出来的 tgz 是否「该有的都在、不该有的都没有」。
 *
 * 纯 JS 解 tar.gz（node:zlib + 手写 ustar/PAX 解析），不 spawn 任何子进程——
 * 本沙箱下 Node child_process 的管道 stdio 会 EPERM，发布校验必须自包含可跑。
 *
 * 判据（全部为硬失败）：
 *   1. 必需入口文件齐全（lib/index.js、lib/client.js、cordis.patch.yml、桌面 main.js、logo）。
 *   2. 所有条目都落在 package.json `files` 白名单内（目录前缀 + 精确文件 + npm 强制附带项）。
 *   3. 不含 node_modules / 测试夹具（test|tests|__tests__|fixtures、*.test.* / *.spec.* / *.snap）。
 *   4. 不含嵌套 tgz、.git、dist-app、.DS_Store。
 *
 * 可直接运行：node scripts/release-check.mjs [tgz路径]
 * 也可被 release.mjs import：import { checkTgz } from './release-check.mjs'
 *
 * @module dsh-pet-dshwe/scripts/release-check
 */
import { readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateRawSync } from 'node:zlib';

/** CRC32 查表（IEEE 802.3，与 gzip 尾部一致）。 */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** 计算 Buffer 的 CRC32。 */
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

/**
 * 解 gzip 并**显式**校验 CRC32 + ISIZE（等价 gzip 规范，门禁不许假绿）。
 *
 * 背景（t12）：本机 Node 24.14 的 `zlib.gunzipSync` 对 ~64MB 的大包会**偶发**抛 `incorrect data check`
 * （实测同一 Buffer 连跑 20 次有 3 次误报），而包本身 CRC32/ISIZE 完全正确——即 gunzipSync 自带尾部校验
 * 在大输入上不可靠。改用稳定的 `inflateRawSync` 解 deflate 体，再用纯 JS CRC32 与 gzip 尾部逐项比对：
 * 任何 CRC32/ISIZE 不符、magic 不对、deflate 损坏都**硬抛错**（由 checkTgz 转成失败），绝不跳过校验或吞错。
 *
 * 假定单 gzip member（npm/pnpm pack 的产物即如此）；如有多 member 需求在此扩展。
 * @param {Buffer} gz - .tgz 原始字节（gzip 容器）
 * @returns {Buffer} 解压后的 tar 字节
 */
export function gunzipTgz(gz) {
  if (!Buffer.isBuffer(gz) || gz.length < 18) throw new Error('不是有效的 gzip（长度不足）');
  if (gz[0] !== 0x1f || gz[1] !== 0x8b || gz[2] !== 0x08) {
    throw new Error('不是有效的 gzip（magic 不是 1f 8b 08）');
  }
  // 解析 gzip 头（10 字节固定 + 可选 FEXTRA/FNAME/FCOMMENT/FHCRC）
  let start = 10;
  const flg = gz[3];
  if (flg & 0x04) start = 12 + gz.readUInt16LE(10); // FEXTRA
  if (flg & 0x08) {
    while (start < gz.length && gz[start] !== 0) start++;
    start++;
  } // FNAME
  if (flg & 0x10) {
    while (start < gz.length && gz[start] !== 0) start++;
    start++;
  } // FCOMMENT
  if (flg & 0x02) start += 2; // FHCRC
  if (start + 8 > gz.length) throw new Error('不是有效的 gzip（头/尾长度不足）');

  const body = gz.subarray(start, gz.length - 8);
  const out = inflateRawSync(body); // 只解 deflate，不依赖 gunzipSync 的尾部校验

  const crcTrailer = gz.readUInt32LE(gz.length - 8);
  const isizeTrailer = gz.readUInt32LE(gz.length - 4);
  const crcActual = crc32(out);
  if (crcActual !== crcTrailer) {
    throw new Error(`gzip CRC32 校验失败（尾部 ${crcTrailer.toString(16)}，实际 ${crcActual.toString(16)}）`);
  }
  if (out.length >>> 0 !== isizeTrailer) {
    throw new Error(`gzip ISIZE 校验失败（尾部 ${isizeTrailer}，实际 ${out.length >>> 0}）`);
  }
  return out;
}

/** 从 Buffer 读取以 NUL 结尾的字符串。 */
function cstr(buf, start, len) {
  let end = start;
  const limit = Math.min(start + len, buf.length);
  while (end < limit && buf[end] !== 0) end++;
  return buf.subarray(start, end).toString('utf8');
}

/** 解析 PAX 扩展头（`<len> key=value\n` 记录序列）。 */
function parsePax(buf) {
  const out = {};
  let i = 0;
  while (i < buf.length) {
    let sp = i;
    while (sp < buf.length && buf[sp] !== 0x20) sp++;
    if (sp >= buf.length) break;
    const len = parseInt(buf.subarray(i, sp).toString('ascii'), 10);
    if (!len || Number.isNaN(len)) break;
    const rec = buf.subarray(sp + 1, i + len).toString('utf8');
    const eq = rec.indexOf('=');
    if (eq >= 0) out[rec.slice(0, eq)] = rec.slice(eq + 1).replace(/\n$/, '');
    i += len;
  }
  return out;
}

/** 解析 ustar/PAX tar，返回常规文件条目 [{path,size}]（目录条目忽略）。 */
export function parseTar(buf) {
  const files = [];
  let offset = 0;
  let longName = null;
  let paxPath = null;
  let paxSize = null;
  while (offset + 512 <= buf.length) {
    const header = buf.subarray(offset, offset + 512);
    // 连续两段全 0 结束；单段全 0 也视为结束（宽进）
    if (header.every((b) => b === 0)) break;
    const name = cstr(header, 0, 100);
    const prefix = cstr(header, 345, 155);
    const sizeField = cstr(header, 124, 12).trim();
    const size = sizeField ? parseInt(sizeField, 8) || 0 : 0;
    const flag = header[156];
    const type = flag === 0 ? '0' : String.fromCharCode(flag);
    offset += 512;
    const dataStart = offset;
    const dataEnd = offset + size;

    if (type === 'L') {
      longName = cstr(buf, dataStart, size);
    } else if (type === 'x' || type === 'g') {
      const rec = parsePax(buf.subarray(dataStart, dataEnd));
      if (rec.path) paxPath = rec.path;
      if (rec.size) paxSize = parseInt(rec.size, 10);
    } else if (type === '0' || type === '') {
      let full = longName ?? (prefix ? `${prefix}/${name}` : name);
      if (paxPath) full = paxPath;
      const realSize = paxSize != null ? paxSize : size;
      // 去掉 npm/pnpm pack 的 "package/" 顶层前缀
      const rel = full.replace(/^\.?\/+/, '').replace(/^package\//, '');
      files.push({ path: rel, size: realSize });
      longName = null;
      paxPath = null;
      paxSize = null;
    }
    // 前进到下一个 512 边界
    offset += Math.ceil(size / 512) * 512;
  }
  return files;
}

/** 由 package.json 的 files 数组构建白名单匹配器（目录前缀 + 精确文件 + npm 强制项）。 */
export function buildWhitelist(files) {
  const dirs = [];
  const literals = new Set();
  for (const raw of files) {
    if (raw.startsWith('!')) continue;
    const entry = raw.replace(/\/+$/, '');
    const last = entry.split('/').pop();
    // 末段带扩展名视为精确文件，否则视为目录根
    if (/\.[A-Za-z0-9]+$/.test(last)) literals.add(entry);
    else dirs.push(entry);
  }
  // npm/pnpm 打包总会附带这些元数据文件，不在 files 里也合法
  const forced = new Set([
    'package.json',
    'README.md',
    'README',
    'README.upstream.md',
    'LICENSE',
    'LICENSE.md',
    'LICENCE',
    'CHANGELOG.md',
    'NOTICE',
  ]);
  const isAllowed = (p) => {
    if (forced.has(p)) return true;
    if (literals.has(p)) return true;
    for (const d of dirs) if (p === d || p.startsWith(`${d}/`)) return true;
    return false;
  };
  return { dirs, literals, forced, isAllowed };
}

/** 逐条校验一个 tgz，返回结构化结果。 */
export function checkTgz(tgzPath, opts = {}) {
  const root = opts.root ?? ROOT;
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const errors = [];
  const warnings = [];
  const fail = (m) => errors.push(m);
  const warn = (m) => warnings.push(m);

  let bytes = 0;
  try {
    bytes = statSync(tgzPath).size;
  } catch {
    return { ok: false, errors: [`tgz 不存在：${tgzPath}`], warnings, entries: [], files: [], bytes: 0 };
  }
  if (bytes <= 0) fail(`tgz 为空：${tgzPath}`);

  let entries;
  try {
    const tarBuf = gunzipTgz(readFileSync(tgzPath));
    entries = parseTar(tarBuf);
  } catch (e) {
    return { ok: false, errors: [`解 tar.gz 失败：${e.message}`], warnings, entries: [], files: [], bytes };
  }
  const paths = entries.map((e) => e.path);
  const pathSet = new Set(paths);

  // 1) 必需入口文件
  const required = [
    'package.json',
    'lib/index.js',
    'lib/client.js',
    'cordis.patch.yml',
    'runtime/electron-helper/main.js',
    'assets/logo.png',
  ];
  for (const f of required) if (!pathSet.has(f)) fail(`缺少必需文件：${f}`);

  // 2) 白名单
  const wl = buildWhitelist(pkg.files ?? []);
  const outside = paths.filter((p) => !wl.isAllowed(p));
  if (outside.length > 0) {
    const shown = outside.slice(0, 20).join('\n    ');
    fail(`有 ${outside.length} 个文件不在 files 白名单内：\n    ${shown}${outside.length > 20 ? '\n    …' : ''}`);
  }

  // 3) 禁止项：node_modules / 测试夹具
  const forbidden = [
    { re: /(^|\/)node_modules(\/|$)/, why: 'node_modules' },
    { re: /(^|\/)test(\/|$)/, why: 'test 目录' },
    { re: /(^|\/)tests(\/|$)/, why: 'tests 目录' },
    { re: /(^|\/)__tests__(\/|$)/, why: '__tests__ 目录' },
    { re: /(^|\/)fixtures?(\/|$)/, why: 'fixtures 夹具目录' },
    { re: /\.(test|spec)\.[cm]?[jt]sx?$/, why: '测试文件 (*.test/*.spec)' },
    { re: /\.snap$/, why: '快照文件 (*.snap)' },
    { re: /\.tgz$/, why: '嵌套 tgz 包' },
    { re: /\.tar\.gz$/, why: '嵌套 tar.gz' },
    { re: /(^|\/)\.git(\.|\/|$)/, why: '.git 目录或残留' },
    { re: /(^|\/)dist-app(\/|$)/, why: 'dist-app 本地构建产物' },
    { re: /(^|\/)\.DS_Store$/, why: '.DS_Store' },
  ];
  for (const { re, why } of forbidden) {
    const hit = paths.filter((p) => re.test(p));
    if (hit.length > 0) fail(`含禁止内容（${why}）：${hit.length} 项，例 ${hit.slice(0, 5).join(', ')}`);
  }

  // 4) 路径卫生
  for (const p of paths) {
    if (p.includes('..')) fail(`可疑路径（含 ..）：${p}`);
    if (/^[A-Za-z]:[\\/]/.test(p) || p.startsWith('/')) fail(`绝对路径：${p}`);
  }

  // 5) 软警告
  const maps = paths.filter((p) => /\.map$/.test(p));
  if (maps.length > 0) warn(`含 ${maps.length} 个 sourcemap (.map)，确认是否需要随包发布`);
  if (entries.length === 0) fail('tgz 内没有任何常规文件条目');

  // 顶层根统计
  const roots = {};
  for (const p of paths) {
    const seg = p.split('/')[0];
    roots[seg] = (roots[seg] ?? 0) + 1;
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    bytes,
    entries,
    files: paths,
    roots,
    whitelist: { dirs: wl.dirs, literals: [...wl.literals] },
    name: pkg.name,
    version: pkg.version,
  };
}

/** CLI 入口 */
function main() {
  const arg = process.argv[2];
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const tgzPath = arg ? resolve(arg) : join(ROOT, 'artifacts', `${pkg.name}-${pkg.version}.tgz`);
  const res = checkTgz(tgzPath);
  console.log(`[release-check] 目标：${tgzPath}`);
  console.log(`[release-check] 字节数：${res.bytes}  条目数：${res.entries.length}`);
  if (res.roots) {
    const roots = Object.entries(res.roots)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k}(${v})`)
      .join('  ');
    console.log(`[release-check] 顶层分布：${roots}`);
  }
  for (const w of res.warnings) console.log(`[release-check] warn: ${w}`);
  if (res.ok) {
    console.log('[release-check] ✓ PASS：files 白名单合规，无 node_modules / 测试夹具 / 嵌套包');
    process.exit(0);
  }
  for (const e of res.errors) console.error(`[release-check] FAIL: ${e}`);
  console.error(`\n[release-check] ✗ ${res.errors.length} 项失败`);
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
