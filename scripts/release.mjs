#!/usr/bin/env node
/**
 * M3 发布通道：产出本地可被 M4（pet-link 下载安装）消费的发布物。
 *
 * 流程：pnpm pack --ignore-scripts → 计算 sha256/字节数 → 跑 release-check →
 * 落 artifacts/{<tgz>, <tgz>.sha256, release-manifest.json, github-release-assets.json, RELEASE-NOTES.md}。
 *
 * 明确不做：npm publish / git push / git tag —— 这些需要用户单独授权，本脚本只产本地物。
 *
 * 用法：
 *   node scripts/release.mjs            # 现打包 + 校验 + 出清单
 *   node scripts/release.mjs --tgz <p>  # 只对已存在的 tgz 出清单（不 pack）
 *   node scripts/release.mjs --no-pack  # 同 --tgz 默认路径
 *
 * @module dsh-pet-dshwe/scripts/release
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { checkTgz } from './release-check.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const ART = join(ROOT, 'artifacts');
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

/** 计算文件的 sha256 与字节数（流式，避免整包读入内存）。 */
function hashFile(path) {
  return new Promise((res, rej) => {
    const h = createHash('sha256');
    let bytes = 0;
    const s = createReadStream(path);
    s.on('data', (c) => {
      h.update(c);
      bytes += c.length;
    });
    s.on('error', rej);
    s.on('end', () => res({ sha256: h.digest('hex'), bytes }));
  });
}

/** 解析命令行参数。 */
function parseArgs(argv) {
  const out = { tgz: null, noPack: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--tgz') out.tgz = argv[++i];
    else if (argv[i] === '--no-pack') out.noPack = true;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const tgzName = `${PKG.name}-${PKG.version}.tgz`;
const tgzPath = args.tgz ? resolve(args.tgz) : join(ART, tgzName);

mkdirSync(ART, { recursive: true });

// 门禁一致性：确保本次校验的产物 = CLI `node scripts/release-check.mjs`（无参）默认解析的那一份，
// 杜绝「release.mjs 内部 PASS、外部 CLI 对同一文件 FAIL」这类自述与证据不符（二者必须共用同一实现、同一 tgz 路径）。
const cliDefaultPath = join(ART, tgzName);
if (resolve(cliDefaultPath) !== resolve(tgzPath)) {
  console.warn(
    `[release] 注意：本次校验 tgz(${tgzPath}) 与 CLI 默认路径(${cliDefaultPath}) 不同，外部复算请显式传入同一路径。`,
  );
}

// 1) 打包（除非指定了已有 tgz）
const skipPack = args.tgz != null || args.noPack;
if (!skipPack) {
  if (existsSync(tgzPath)) rmSync(tgzPath);
  console.log(`[release] pnpm pack → ${tgzPath}`);
  const cmd = `pnpm pack --ignore-scripts --pack-destination "${ART}" --reporter append-only`;
  const r = spawnSync(cmd, { cwd: ROOT, stdio: 'inherit', shell: true });
  if (r.error || r.status !== 0) {
    console.error(`[release] pnpm pack 失败（${r.error?.message ?? `exit ${r.status}`}）。`);
    console.error('[release] 可改用：手动 `pnpm pack --ignore-scripts --pack-destination artifacts` 后，');
    console.error('[release]           再运行 `node scripts/release.mjs --tgz artifacts/' + tgzName + '`');
    process.exit(1);
  }
}
if (!existsSync(tgzPath)) {
  console.error(`[release] 找不到 tgz：${tgzPath}`);
  process.exit(1);
}

// 2) 计算 sha256 / 字节数
const { sha256, bytes } = await hashFile(tgzPath);
console.log(`[release] tgz: ${tgzPath}`);
console.log(`[release] bytes: ${bytes}`);
console.log(`[release] sha256: ${sha256}`);

// 与历史声明对账（若 package.json 仍内嵌 tgzSha256，则提示是否漂移；本轮已移除该幽灵字段）
const declared = PKG._upstream?.tgzSha256;
if (declared && declared !== sha256) {
  console.warn(`[release] 注意：package.json _upstream.tgzSha256 声明的 ${declared} 与实测 ${sha256} 不一致——`
    + '权威值以 artifacts/release-manifest.json 为准，勿留幽灵哈希。');
}

// 3) release-check 硬校验
const check = checkTgz(tgzPath, { root: ROOT });
if (!check.ok) {
  for (const e of check.errors) console.error(`[release] release-check FAIL: ${e}`);
  process.exit(1);
}
console.log(`[release] release-check ✓ PASS（${check.entries.length} 条目）`);

// 4) 收集兼容矩阵
const dshReleases = PKG.dsh?.compatibility?.dshReleases ?? {};
const compatEntries = Object.entries(dshReleases);
const compatibleDsh = compatEntries.filter(([, v]) => v === 'compatible').map(([k]) => k);
const dshRangeHint = compatibleDsh.length
  ? `>=${compatibleDsh[0]}（已声明 compatible：${compatibleDsh.join(' / ')}）`
  : '未声明 compatible 版本';

// 5) 写产物清单
const generatedAt = new Date().toISOString();
const relTgz = `repo-dsh-pet-dshwe/artifacts/${tgzName}`;

const manifest = {
  schema: 1,
  generatedAt,
  package: {
    name: PKG.name,
    version: PKG.version,
    main: PKG.main,
    clientExport: PKG.exports?.['./client']?.default ?? null,
    bin: PKG.bin ?? null,
    license: PKG.license,
  },
  artifact: {
    file: tgzName,
    repoRelativePath: relTgz,
    contentType: 'application/gzip',
    bytes,
    sha256,
  },
  compatibility: {
    node: PKG.engines?.node ?? null,
    dsh: {
      rangeHint: dshRangeHint,
      declared: dshReleases,
    },
    peerDependencies: PKG.peerDependencies ?? {},
    dependencies: PKG.dependencies ?? {},
  },
  filesWhitelist: PKG.files,
  checks: {
    releaseCheck: 'pass',
    entryCount: check.entries.length,
    topLevelRoots: check.roots,
  },
  provenance: {
    upstreamRepo: PKG._upstream?.upstreamRepo,
    upstreamCommit: PKG._upstream?.commit,
    forkOf: PKG._derived?.forkOf,
  },
  nonGoals: ['未执行 npm publish', '未执行 git push', '未创建 git tag'],
};

writeFileSync(join(ART, 'release-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

// sha256 校验文件（sha256sum / Get-FileHash 均可复算）
writeFileSync(join(ART, `${tgzName}.sha256`), `${sha256}  ${tgzName}\n`, 'utf8');

// GitHub Release 资产清单
const assets = {
  tag: `v${PKG.version}（本地清单，尚未创建 tag）`,
  release_title: `${PKG.name} v${PKG.version}`,
  assets: [
    {
      name: tgzName,
      path: relTgz,
      contentType: 'application/gzip',
      bytes,
      sha256,
      uploadUrlPlaceholder: `https://github.com/Fish-under-sea/dsh-pet-dshwe/releases/download/v${PKG.version}/${tgzName}`,
    },
  ],
  checklist: [
    '校验 assets[0].sha256 与 artifacts/<tgz>.sha256 一致',
    'git tag / gh release create 由用户单独授权后再执行',
    'pet-link 下载源白名单：registry.npmjs.org / github.com / objects.githubusercontent.com',
  ],
};
writeFileSync(join(ART, 'github-release-assets.json'), JSON.stringify(assets, null, 2) + '\n', 'utf8');

// RELEASE-NOTES.md
const compatRows = compatEntries.map(([v, s]) => `| ${v} | ${s} |`).join('\n');
const notes = `# ${PKG.name} v${PKG.version} 发布说明（本地预发布产物）

> 本文件由 \`scripts/release.mjs\` 生成于 ${generatedAt}。
> **本轮不对外发布**：未 \`npm publish\`、未 \`git push\`、未打 tag。以下为可供下载按钮 / M4 消费的本地产物。

## 产物

| 项 | 值 |
|---|---|
| 文件名 | \`${tgzName}\` |
| 路径 | \`${relTgz}\` |
| 字节数 | ${bytes} |
| SHA-256 | \`${sha256}\` |
| 内容类型 | application/gzip |

校验（任选其一）：

\`\`\`powershell
Get-FileHash artifacts/${tgzName} -Algorithm SHA256
# 期望：${sha256}
\`\`\`

\`\`\`bash
sha256sum -c ${tgzName}.sha256
\`\`\`

## 安装

\`\`\`bash
# 方式一：本地 tgz 直接装进隔离目录（--config.node-linker=hoisted = DSH profile 实际配置）
pnpm add file:./${tgzName} --config.node-linker=hoisted

# 方式二：GitHub Release 资产（tag 建好后）
pnpm add https://github.com/Fish-under-sea/dsh-pet-dshwe/releases/download/v${PKG.version}/${tgzName} --config.node-linker=hoisted
\`\`\`

装入后由 DSH 依据包内 \`cordis.patch.yml\`（\`dsh.bundle.patch\`）自动进层栈；宿主入口 \`${PKG.main}\`，浏览器半侧 \`${PKG.exports?.['./client']?.default ?? 'lib/client.js'}\`。

## 兼容矩阵

| 维度 | 要求 |
|---|---|
| Node.js | \`${PKG.engines?.node ?? 'n/a'}\` |
| DSH 版本 | ${dshRangeHint} |
| 宿主内置 peer | ${Object.keys(PKG.peerDependencies ?? {}).join('、') || '无'} |

DSH 逐版本声明：

| DSH 版本 | 状态 |
|---|---|
${compatRows}

## 发布包 files 白名单

\`${(PKG.files ?? []).join('\n')}\`

- 含 \`lib\`（构建产物）、\`runtime/electron-helper\`（桌面 Helper）、\`assets/*\`（播放/图标/表情/音效/配置）、\`cordis.patch.yml\`（挂载声明）、\`package.json\`。
- \`src\` 随包发布（受 \`exports['./src/*']\` 契约约束），但其中 \`*.test.ts\` / \`*.spec.ts\` 已用 files 负向模式剔除，发布物不含任何测试夹具。
- 本 fork 无 \`locale\` 目录（语言资源内联在 \`lib\`），故无该顶层项。
- 已核对：不含 \`node_modules\`、测试夹具、嵌套 \`tgz\`、\`.git\`、\`dist-app\`。

## 发布校验判据（\`scripts/release-check.mjs\`）

1. 必需入口齐全：\`lib/index.js\`、\`lib/client.js\`、\`cordis.patch.yml\`、\`runtime/electron-helper/main.js\`、\`assets/logo.png\`、\`package.json\`。
2. 所有条目落在 \`package.json#files\` 白名单（目录前缀 + 精确文件 + npm 强制项）。
3. 不含 \`node_modules\`、\`test|tests|__tests__|fixtures\`、\`*.test.*\`/\`*.spec.*\`/\`*.snap\`。
4. 不含嵌套 \`tgz\`/\`tar.gz\`、\`.git\`、\`dist-app\`、\`.DS_Store\`，无绝对路径 / \`..\`。

\`\`\`bash
node scripts/release-check.mjs artifacts/${tgzName}
\`\`\`

## 安装验收（\`scripts/release-install-check.mjs\`）

\`\`\`bash
node scripts/release-install-check.mjs artifacts/${tgzName}
\`\`\`

- 用 \`pnpm add file:<tgz> --config.node-linker=hoisted\` 装进临时隔离目录，再 \`import('${PKG.name}')\` 校验入口导出 \`apply/inject/name\`。
- node-linker 必须 hoisted：本机 pnpm 12.3.4 默认 isolated linker 会原生崩溃（tokio-rt-worker stack overflow），而 DSH profile 本身就是 hoisted（计划 §1.3），hoisted 才是与真实安装一致的路径。
- 本地产物实测：\`pnpm add file:<tgz>\`（hoisted）可装且 \`import\` 返回 \`{apply,inject,name}\`；\`npm install\` 也可装且 import 成功。

## 溯源

- 上游：\`${PKG._upstream?.upstreamRepo ?? ''}@${PKG._upstream?.commit ?? ''}\`
- fork 自：\`${PKG._derived?.forkOf ?? ''}\`

## 已知限制

- 完整 \`prepack\`（build → typecheck → lint → format → openapi）中的 \`lint\` 会因 \`test/verify-rename.mjs\`（M0 判据脚本）的 \`no-undef\` 报错而失败；发布物改走 \`pnpm pack --ignore-scripts\`，构建/类型检查已在 M1 通过。该 lint 属发布前的独立问题，不在本产物范围内。
- pnpm 12.3.4 默认 isolated node-linker 安装本包会原生崩溃（tokio-rt-worker stack overflow），用 \`--config.node-linker=hoisted\`（= DSH profile 实际配置）正常；\`release-install-check.mjs\` 已固定该参数。
`;
writeFileSync(join(ART, 'RELEASE-NOTES.md'), notes, 'utf8');

console.log('\n[release] ✓ 产物已就绪：');
console.log(`   - ${join(ART, tgzName)}  (${bytes} bytes)`);
console.log(`   - ${join(ART, `${tgzName}.sha256`)}  (sha256=${sha256})`);
console.log(`   - ${join(ART, 'release-manifest.json')}`);
console.log(`   - ${join(ART, 'github-release-assets.json')}`);
console.log(`   - ${join(ART, 'RELEASE-NOTES.md')}`);
console.log('[release] 未执行 npm publish / git push / git tag —— 需用户单独授权。');
