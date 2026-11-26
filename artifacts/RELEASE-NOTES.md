# dshpet-dshwe v0.4.2 发布说明（本地预发布产物）

> 本文件由 `scripts/release.mjs` 生成于 2026-11-26T12:08:57.965Z。
> **本轮不对外发布**：未 `npm publish`、未 `git push`、未打 tag。以下为可供下载按钮 / M4 消费的本地产物。

## 产物

| 项       | 值                                                                 |
| -------- | ------------------------------------------------------------------ |
| 文件名   | `dshpet-dshwe-0.4.2.tgz`                                           |
| 路径     | `artifacts/dshpet-dshwe-0.4.2.tgz`                                 |
| 字节数   | 85069771                                                           |
| SHA-256  | `5630b4f3532c87bb480a4a8d15e78a2e4d61c8a9e917ff8bb992593205e6da9e` |
| 内容类型 | application/gzip                                                   |

校验（任选其一）：

```powershell
Get-FileHash artifacts/dshpet-dshwe-0.4.2.tgz -Algorithm SHA256
# 期望：5630b4f3532c87bb480a4a8d15e78a2e4d61c8a9e917ff8bb992593205e6da9e
```

```bash
sha256sum -c dshpet-dshwe-0.4.2.tgz.sha256
```

## 安装

```bash
# 方式一：本地 tgz 直接装进隔离目录（--config.node-linker=hoisted = DSH profile 实际配置）
pnpm add file:./dshpet-dshwe-0.4.2.tgz --config.node-linker=hoisted

# 方式二：GitHub Release 资产（tag 建好后）
pnpm add https://github.com/Fish-under-sea/dshpet-dshwe/releases/download/v0.4.2/dshpet-dshwe-0.4.2.tgz --config.node-linker=hoisted
```

装入后由 DSH 依据包内 `cordis.patch.yml`（`dsh.bundle.patch`）自动进层栈；宿主入口 `lib/index.js`，浏览器半侧 `./lib/client.js`。

## 兼容矩阵

| 维度          | 要求                                                                                                                                                                                                                                                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js       | `>=22.12.0`                                                                                                                                                                                                                                                                                                                           |
| DSH 版本      | >=0.2.2-rc.4（已声明 compatible：0.2.2-rc.4 / 0.2.2-rc.5 / 0.2.3-alpha.2）                                                                                                                                                                                                                                                            |
| 宿主内置 peer | @deepseek-ai/cordis、@deepseek-ai/dsh-agent-default-model、@deepseek-ai/dsh-client-connection、@deepseek-ai/dsh-client-ui-primitives、@deepseek-ai/dsh-client-ui-slots、@deepseek-ai/dsh-commands、@deepseek-ai/dsh-credentials、@deepseek-ai/dsh-home-paths、@deepseek-ai/dsh-host-webserver、@deepseek-ai/dsh-llm、react、react-dom |

DSH 逐版本声明：

| DSH 版本      | 状态       |
| ------------- | ---------- |
| 0.2.2-rc.4    | compatible |
| 0.2.2-rc.5    | compatible |
| 0.2.3-alpha.2 | compatible |

## 发布包 files 白名单

`lib
src
assets/webm
runtime/electron-helper
assets/fonts
assets/pic
assets/memes
assets/sound
assets/config.jsonc
assets/logo.png
scripts/ensure-electron.mjs
cordis.patch.yml
!src/**/*.test.ts
!src/**/*.test.tsx
!src/**/*.spec.ts
!src/**/*.spec.tsx`

- 含 `lib`（构建产物）、`runtime/electron-helper`（桌面 Helper）、`assets/*`（播放/图标/表情/音效/配置）、`cordis.patch.yml`（挂载声明）、`package.json`。
- `src` 随包发布（受 `exports['./src/*']` 契约约束），但其中 `*.test.ts` / `*.spec.ts` 已用 files 负向模式剔除，发布物不含任何测试夹具。
- 本 fork 无 `locale` 目录（语言资源内联在 `lib`），故无该顶层项。
- 已核对：不含 `node_modules`、测试夹具、嵌套 `tgz`、`.git`、`dist-app`。

## 发布校验判据（`scripts/release-check.mjs`）

1. 必需入口齐全：`lib/index.js`、`lib/client.js`、`cordis.patch.yml`、`runtime/electron-helper/main.js`、`assets/logo.png`、`package.json`。
2. 所有条目落在 `package.json#files` 白名单（目录前缀 + 精确文件 + npm 强制项）。
3. 不含 `node_modules`、`test|tests|__tests__|fixtures`、`*.test.*`/`*.spec.*`/`*.snap`。
4. 不含嵌套 `tgz`/`tar.gz`、`.git`、`dist-app`、`.DS_Store`，无绝对路径 / `..`。

```bash
node scripts/release-check.mjs artifacts/dshpet-dshwe-0.4.2.tgz
```

## 安装验收（`scripts/release-install-check.mjs`）

```bash
node scripts/release-install-check.mjs artifacts/dshpet-dshwe-0.4.2.tgz
```

- 用 `pnpm add file:<tgz> --config.node-linker=hoisted` 装进临时隔离目录，再 `import('dshpet-dshwe')` 校验入口导出 `apply/inject/name`。
- node-linker 必须 hoisted：本机 pnpm 12.3.4 默认 isolated linker 会原生崩溃（tokio-rt-worker stack overflow），而 DSH profile 本身就是 hoisted（计划 §1.3），hoisted 才是与真实安装一致的路径。
- 本地产物实测：`pnpm add file:<tgz>`（hoisted）可装且 `import` 返回 `{apply,inject,name}`；`npm install` 也可装且 import 成功。

## 溯源

- 上游：`PC2005-cloud/dsh-pet@3ec5f5f`
- fork 自：`dsh-pet`

## 已知限制

- pnpm 12.3.4 默认 isolated node-linker 安装本包会原生崩溃（tokio-rt-worker stack overflow），用 `--config.node-linker=hoisted`（= DSH profile 实际配置）正常；`release-install-check.mjs` 已固定该参数。
