# Contributing / 参与贡献（dsh-pet-dshwe）

感谢参与改进 `dsh-pet-dshwe`。本仓是 [PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet) 的全量 fork（改名独立共存），贡献流程分两类：普通功能 / bug 走通用流程，**涉及上游同步的改动走本文件的上游 merge 流程**。

## 构建、测试与发布（通用流程）

前置要求 Node.js >=22.12.0（本仓 `package.json` 的 `engines.node`）。在仓库根目录：

```sh
npm install                # 安装依赖（含 devDependencies）
npm run build              # tsdown 构建四产物 + build-desktop-core + gen-types
npm test                   # 全量单测（src/**/*.test.ts）
npm run typecheck          # tsc --noEmit 全量类型检查
```

- `lib/` 是构建产物、不入库：改任何 `src/**` 后先 `npm run build` 再验证；不要手改 `lib/`。
- `src/client/**` 与 `src/shared/**` 的单测可以在无浏览器环境下整跑：`node --experimental-strip-types --import ./scripts/test-register.mjs --test --test-isolation=none "src/client/**/*.test.ts" "src/shared/**/*.test.ts"`（本机若对默认每文件子进程隔离报 spawn EPERM，用 `--test-isolation=none` 同进程跑，结果等价）。
- 改名判据：`npm run verify:rename`（`node test/verify-rename.mjs`）——全仓扫描旧身份字符串，0 残留才通过；任何动身份相关字符串的改动都要跑它。
- 发布产物与校验：`npm run release` 产出 `artifacts/` 下的 tgz + manifest + 侧车哈希，`npm run release:check` 为门禁（纯 JS 解包校验，不依赖外部 tar）。**发布需要明确批准，不要自行 `npm publish`。**

## 上游 merge 流程（本仓特有）

本 fork 固定基线为上游 `dsh-pet@3ec5f5f`，改名是机械但量大的改动（路由段 372 处 / 服务名 30 处 / 包名 53 处，全部收敛到常量后全局替换），所以**每次并入上游更新都有一条不变的收尾线**：

1. **先拉上游、后跑判据**：`git fetch https://github.com/PC2005-cloud/dsh-pet.git && git merge <上游 commit>`。合并允许冲突，但不允许「半改状态」合并——新旧身份字符串并存是最难查的形态。
2. **冲突处理口径**：凡是上游改动落在**身份字符串**上的（`ROUTE_SEGMENT`、`PET_SERVICE`、包名、scheme、数据根），一律保 fork 命名；其余（动画、物理、聊天、余额等功能语义）保上游。拿不准时看 `src/shared/constants.ts`——它是身份的唯一真源。
3. **合并后必跑三条**（缺一不可）：
   - `npm run build && npm run typecheck`——构建与类型全绿；
   - `npm test`——单测全绿或逐条可解释差异；
   - `node test/verify-rename.mjs`——**旧身份 0 残留**（这条挡住「上游引入了旧字符串」的回退）。
4. **`link.*` 扩展面的回归**：上游若动了睡觉 / 播放位 / 气泡 / 抛掷等与 `link.*` 交叠的语义，除上游单测外还要跑联动侧的回归（消费方仓库 `dsh-plugin-wallpaper-engine` 的 `npm run verify:pet-link`，需要其 `node_modules` 与构建产物就绪）。sleep/wake 与第三方点播抢播放位的仲裁口径（锁 > 睡）在 [`docs/2026-10-30-M2-link-control-surface.md`](docs/2026-10-30-M2-link-control-surface.md) §3 有定义。
5. **重新发布产物**：并入上游功能后按 release 流程重出 tgz 并更新 `artifacts/` 四件套（tgz / `.sha256` / `release-manifest.json` / `github-release-assets.json`），哈希与字节数只以 `artifacts/` 侧车为准。

## 提交约定

- 每个提交一个主题；与上游同步的合并提交在说明里写明上游 commit。
- 涉及形象素材的改动注意「许可」一节：代码 MIT、素材 CC BY-NC-SA 4.0 禁商用，fork 自带素材不得移出授权边界。

## 反馈

bug 与体验问题请到 [issues](https://github.com/Fish-under-sea/dsh-pet-dshwe/issues)；**新功能先开 issue** 说清使用场景再动手。上游本体的功能问题请回到上游仓库反馈——本仓只维护 fork 与联动扩展面。
