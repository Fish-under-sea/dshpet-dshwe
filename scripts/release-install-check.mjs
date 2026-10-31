#!/usr/bin/env node
/**
 * 安装冒烟：把 artifacts 里的 tgz 用 `pnpm add file:<tgz>` 装进临时隔离目录，再 import 入口，
 * 验证「可安装 + 可加载」——即 M4 下载按钮装完之后能用。
 *
 * 关键点：用 `--config.node-linker=hoisted`。本机 pnpm 12.3.4 在默认 isolated linker 下
 * 会出现原生崩溃（tokio-rt-worker stack overflow），而 DSH profile 本身就是 hoisted
 * （见计划 §1.3 pnpm-workspace.yaml: nodeLinker: hoisted），故 hoisted 才是与真实安装一致的路径。
 *
 * 用法：node scripts/release-install-check.mjs [tgz路径]
 * 退出码 0 = 安装 + import 入口均成功。
 *
 * @module dsh-pet-dshwe/scripts/release-install-check
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const tgzPath = process.argv[2]
  ? resolve(process.argv[2])
  : join(ROOT, 'artifacts', `${PKG.name}-${PKG.version}.tgz`);

const work = join(ROOT, 'artifacts', '_install-check');
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
writeFileSync(
  join(work, 'package.json'),
  JSON.stringify({ name: 'install-check', private: true, version: '0.0.0', type: 'module' }, null, 2) + '\n',
  'utf8',
);

console.log(`[install-check] pnpm add file:${tgzPath}  (node-linker=hoisted)`);
const add = spawnSync(
  `pnpm add "file:${tgzPath}" --ignore-scripts --ignore-workspace --config.node-linker=hoisted --reporter append-only`,
  { cwd: work, stdio: 'inherit', shell: true },
);
if (add.status !== 0) {
  console.error(`[install-check] pnpm add 失败（exit ${add.status}）`);
  process.exit(1);
}

// 装完在隔离目录内 import 入口，确认能加载出 Cordis 插件面（apply/inject/name）
writeFileSync(
  join(work, 'probe.mjs'),
  `import('${PKG.name}')
  .then((m) => {
    const keys = Object.keys(m);
    if (typeof m.apply !== 'function' || typeof m.name !== 'string') {
      throw new Error('入口未导出 apply/name：' + JSON.stringify(keys));
    }
    console.log('[install-check] import OK，导出：' + JSON.stringify(keys) + '  name=' + m.name);
  })
  .catch((e) => { console.error('[install-check] import FAIL：' + e.message); process.exit(1); });
`,
  'utf8',
);
const imp = spawnSync(process.execPath, [join(work, 'probe.mjs')], { cwd: work, stdio: 'inherit' });
if (imp.status !== 0) {
  console.error(`[install-check] import 入口失败（exit ${imp.status}）`);
  process.exit(1);
}

console.log('[install-check] ✓ PASS：pnpm add file:<tgz> 装入隔离目录并成功 import 入口');
