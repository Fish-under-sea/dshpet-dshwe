#!/usr/bin/env node
/**
 * 发布门禁回归夹具（t12）：
 *  - 对 artifacts/ 下真实 tgz：checkTgz 必须 PASS，且 parseTar 条目数 = `tar -tzf` 条目数（交叉校验）。
 *  - 对故意损坏的副本（中间 64 字节取反）：checkTgz 必须 FAIL（门禁不许假绿）。
 *
 * 直接运行（在本沙箱里避免 node --test 每文件子进程 spawn EPERM）：
 *   node scripts/release-check.test.mjs
 * @module dsh-pet-dshwe/scripts/release-check.test
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkTgz, gunzipTgz } from './release-check.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const TGZ = path.join(ROOT, 'artifacts', `${pkg.name}-${pkg.version}.tgz`);

/**
 * 用系统 `tar -tzf` 数条目。沙箱里 child_process 的管道 stdio 会 EPERM，
 * 故让 tar 把清单重定向到临时文件、spawn 用 stdio:'ignore'（不建管道），再读文件计数。
 * @param {string} tgzAbs 绝对路径
 * @returns {number} 条目数
 */
function tarEntryCount(tgzAbs) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'rc-tar-'));
  const out = path.join(dir, 'list.txt');
  try {
    const cmd = `tar -tzf "${tgzAbs}" > "${out}"`;
    const r = spawnSync(cmd, { shell: true, stdio: 'ignore' });
    if (r.error) throw new Error('tar 调用失败：' + (r.error.code || r.error.message));
    if (r.status !== 0) throw new Error('tar 退出码 ' + r.status);
    return readFileSync(out, 'utf8').split(/\r?\n/).filter(Boolean).length;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('真实产物：checkTgz PASS，条目数与 tar -tzf 交叉校验一致', () => {
  const res = checkTgz(TGZ, { root: ROOT });
  assert.equal(res.ok, true, '有效 tgz 应 PASS，实际错误：' + JSON.stringify(res.errors));
  assert.ok(res.entries.length > 0, '条目数应 > 0');
  const tarCount = tarEntryCount(TGZ);
  assert.equal(res.entries.length, tarCount, `parseTar=${res.entries.length} 与 tar -tzf=${tarCount} 不一致`);
  // gunzipTgz 必须稳定且校验 CRC32/ISIZE 通过：连续解 3 次结果一致（防 gunzipSync 式偶发误报回归）
  let firstLen = -1;
  for (let i = 0; i < 3; i++) {
    const tarBuf = gunzipTgz(readFileSync(TGZ));
    assert.ok(tarBuf.length > 0, 'gunzip 后 tar 字节应非空');
    if (firstLen < 0) firstLen = tarBuf.length;
    assert.equal(tarBuf.length, firstLen, '多次解压长度应一致（不允许偶发失败/截断）');
  }
});

test('损坏副本（改中间 64 字节）：checkTgz 必须 FAIL（不假绿）', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'rc-bad-'));
  const bad = path.join(dir, 'bad.tgz');
  try {
    const buf = Buffer.from(readFileSync(TGZ));
    const mid = Math.floor(buf.length / 2);
    for (let i = 0; i < 64 && mid + i < buf.length; i++) buf[mid + i] = buf[mid + i] ^ 0xff;
    writeFileSync(bad, buf);
    const res = checkTgz(bad, { root: ROOT });
    assert.equal(res.ok, false, '损坏副本不应 PASS');
    assert.ok(res.errors.length > 0, '应有错误');
    assert.ok(
      res.errors.some((e) => /解 tar\.gz 失败/.test(e)),
      '应报解压/校验失败（CRC/ISIZE/deflate），实际：' + JSON.stringify(res.errors),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
