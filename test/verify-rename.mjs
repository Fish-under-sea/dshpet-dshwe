#!/usr/bin/env node
/**
 * 改名判据（M0/M1）：全仓不得残留旧身份串。
 *
 * 判据覆盖“身份级” token：HTTP 路由段、Cordis 服务名、包名（单/双引号）、桌面 bridge scheme、
 * 桌面应用名、@module 包路径、bundle entry id、bin 名、上游仓库 URL、uninstall 命令。
 *
 * 有意**不**纳入判据的内部实现标识（改名会触碰交互/样式逻辑，且不受跨插件共存影响）：
 *   - CSS 类名 `.dsh-pet-*` 与 CSS 变量 `--dsh-pet-*`
 *   - 控制台日志 tag `[dsh-pet]` / `[dsh-pet-desktop-helper]`
 *   - effect 标签与错误前缀 `'dsh-pet: ...'`
 *
 * 白名单：LICENSE、README.upstream.md 整份保留；派生/上游致谢行（含 上游/upstream/fork/派生 等）跳过。
 * 注意：本文件自身定义里含旧 token，扫描时跳过自身。
 *
 * 用法：node test/verify-rename.mjs   （在仓库根执行；退出码 0 = 通过，1 = 有残留）
 * @module dsh-pet-dshwe/test/verify-rename
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEXT_EXT = /\.(ts|tsx|js|mjs|cjs|json|jsonc|yml|yaml|md|html|css)$/;
const SKIP_DIRS = new Set(['node_modules', '.git', 'lib', 'dist', 'dist-app']);
const SKIP_REL = new Set(['test/verify-rename.mjs']);
const WHITELIST_FILES = new Set(['LICENSE', 'README.upstream.md']);
const ATTRIBUTION_RE = /(上游|upstream|forkOf|\bfork\b|派生|感谢|致谢|_derived|原始作者)/i;

const FORBIDDEN = [
  { id: 'route', re: /\/dsh-pet-7340/g, hint: 'HTTP 路由段旧名' },
  { id: 'service', re: /petApi7340/g, hint: 'Cordis 服务名旧名' },
  { id: 'pkg-single', re: /'dsh-pet'/g, hint: '包名旧名（单引号）' },
  { id: 'pkg-double', re: /"dsh-pet"/g, hint: '包名旧名（双引号）' },
  { id: 'scheme', re: /dsh-pet-bridge/g, hint: '桌面 bridge scheme 旧名' },
  { id: 'app-name', re: /dsh-pet-electron-helper/g, hint: '桌面应用名旧名' },
  { id: 'module-tag', re: /@module dsh-pet\//g, hint: '@module 包路径旧名' },
  { id: 'bin-name', re: /dsh-pet-standalone/g, hint: 'bin 名旧名' },
  { id: 'upstream-url', re: /PC2005-cloud\/dsh-pet/g, hint: '上游仓库 URL 未指向 fork（致谢行除外）' },
  { id: 'yaml-id', re: /(^|[^\w-])id:\s*dsh-pet(?![\w-])/g, hint: 'bundle entry id 旧名' },
  { id: 'eb-product', re: /productName:\s*dsh-pet(?![\w-])/g, hint: 'electron-builder productName 旧名' },
  { id: 'eb-copyright', re: /copyright:\s*dsh-pet(?![\w-])/g, hint: 'electron-builder copyright 旧名' },
  { id: 'appid', re: /com\.pc2005\.dsh-pet(?![\w-])/g, hint: 'appId 旧名' },
  { id: 'uninstall', re: /remove dsh-pet'/g, hint: '卸载命令旧名' },
  // t11 补：插件模块名导出（plugin object name），M1 曾漏；短串 'pet' 不在其它 token 判据里。
  { id: 'plugin-name', re: /export const name\s*=\s*'pet'/g, hint: '插件模块名旧名（export const name = pet）' },
];

function walk(d, acc) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      walk(p, acc);
    } else acc.push(p);
  }
  return acc;
}

const errors = [];
const violationsByToken = {};
let scanned = 0;

for (const file of walk(ROOT, [])) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  if (SKIP_REL.has(rel) || WHITELIST_FILES.has(rel)) continue;
  if (!TEXT_EXT.test(file)) continue;
  scanned += 1;
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, i) => {
    if (ATTRIBUTION_RE.test(line)) return;
    for (const rule of FORBIDDEN) {
      rule.re.lastIndex = 0;
      if (rule.re.test(line)) {
        violationsByToken[rule.id] = (violationsByToken[rule.id] || 0) + 1;
        errors.push(`${rel}:${i + 1}  [${rule.id}] ${rule.hint}  ->  ${line.trim().slice(0, 160)}`);
      }
    }
  });
}

const positives = [];
function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}
function assertContains(rel, needle) {
  if (!read(rel).includes(needle)) positives.push(`缺少正名：${rel} 里应有 ${JSON.stringify(needle)}`);
}
assertContains('src/shared/constants.ts', "'/dsh-pet-dshwe-7340'");
assertContains('src/shared/constants.ts', "PET_SERVICE = 'petApiDshwe'");
assertContains('cordis.patch.yml', 'id: dshpet-dshwe');
assertContains('cordis.patch.yml', "name: 'dshpet-dshwe'");
assertContains('scripts/check-openapi.mjs', "'/dsh-pet-dshwe-7340'");
// 插件对象自身导出名（插件列表/日志身份）必须等于包名 dshpet-dshwe
assertContains('src/host/index.ts', "export const name = 'dshpet-dshwe'");
assertContains('src/client/app.ts', "const name = 'dshpet-dshwe';");
if (read('src/client/index.ts').includes("id: 'dsh-pet-dshwe'")) {
  positives.push("src/client/index.ts 不得残留旧注册 id: 'dsh-pet-dshwe'");
}

const pkg = JSON.parse(read('package.json'));
if (pkg.name !== 'dshpet-dshwe') positives.push(`package.json name 应为 dshpet-dshwe，实际 ${pkg.name}`);
if (fs.existsSync(path.join(ROOT, 'lib/client.js'))) {
  const clientJs = read('lib/client.js');
  const m = clientJs.match(/__ModuleLoader__\.load\(\s*\{\s*id:\s*["']([^"']+)["']/);
  if (!m || m[1] !== pkg.name) {
    positives.push(`lib/client.js 注册 id 应为 ${pkg.name}，实际 ${m ? m[1] : '(缺失)'}`);
  }
}
if (!pkg._derived || pkg._derived.forkOf !== 'dsh-pet') positives.push('package.json 缺少 _derived.forkOf 派生声明');
if (!pkg._upstream || pkg._upstream.commit !== '3ec5f5f') positives.push('package.json 缺少 _upstream.commit=3ec5f5f');
for (const f of ['README.upstream.md', 'LICENSE']) {
  if (!fs.existsSync(path.join(ROOT, f))) positives.push(`缺少白名单保留文件：${f}`);
}

const totalViolations = errors.length;
if (totalViolations > 0 || positives.length > 0) {
  console.error(`\n✗ 改名判据失败：残留 ${totalViolations} 处，正向断言缺 ${positives.length} 项\n`);
  for (const [id, n] of Object.entries(violationsByToken)) console.error(`  - ${id}: ${n}`);
  if (errors.length) {
    console.error('\n残留明细：');
    for (const e of errors.slice(0, 200)) console.error('  ' + e);
    if (errors.length > 200) console.error(`  ... 另有 ${errors.length - 200} 处`);
  }
  if (positives.length) {
    console.error('\n正向断言：');
    for (const p of positives) console.error('  ' + p);
  }
  process.exit(1);
}

console.log(`✓ 改名判据通过：扫描 ${scanned} 个文本文件，旧身份串 0 残留，正向断言全部满足。`);
