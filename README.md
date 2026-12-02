<div align="center">

<img src="assets/logo.png" alt="dshpet-dshwe" width="96">

# dshpet-dshwe 🐟

<p><a href="README.md"><b>简体中文</b></a> · <a href="README.en.md">English</a></p>

<p>
  <img alt="Status" src="https://img.shields.io/badge/Status-Maintained%20%7C%20%E5%B8%B8%E8%A7%84%E7%BB%B4%E6%8A%A4-1f6feb?style=flat-square">
  <a href="https://www.npmjs.com/package/dshpet-dshwe"><img alt="npm version" src="https://img.shields.io/npm/v/dshpet-dshwe?label=npm&color=4f8cff&style=flat-square"></a>
  <a href="https://www.npmjs.com/package/dshpet-dshwe"><img alt="npm downloads" src="https://img.shields.io/npm/dt/dshpet-dshwe?label=%E4%B8%8B%E8%BD%BD&color=4f8cff&style=flat-square"></a>
  <a href="LICENSE"><img alt="license" src="https://img.shields.io/github/license/Fish-under-sea/dshpet-dshwe?label=license&style=flat-square"></a>
  <img alt="platform" src="https://img.shields.io/badge/platform-DeepSeek%20Harness%20Web-8A2BE2?style=flat-square">
  <img alt="assets" src="https://img.shields.io/badge/assets-9%20animations%20%2B%205%20memes-ff69b4?style=flat-square">
</p>

<p><b>一只住在 DeepSeek Harness 里、会帮你拉开侧边栏的桌面宠物 —— 基于 dsh-pet 快照的 DSHWE 联动改编版。</b></p>

</div>

> [!NOTE]
> **维护状态：常规维护（Maintained）** — 本项目持续跟进上游适配与关键功能完善。核心主力项目请见 [Fish-under-sea 主页](https://github.com/Fish-under-sea)。

本项目是 [**dsh-pet**](https://github.com/PC2005-cloud/dsh-pet) 的 **DSHWE 联动改编版**（包名 `dshpet-dshwe`）：基于上游 `3ec5f5f`（2026-10-30）的全量代码快照重命名并加入与 DSH Wallpaper Engine 的联动演出。

> **口径说明**：联动版 = 加入联动演出的改编版，不等于跟随上游更新的镜像版。**本包不承诺定期跟随上游更新**——上游的新动画、协议字段与修复按 issue 驱动同步并在下方「兼容基线」中更新记录。

## ✨ 核心特性与兼容基线

基于该上游快照，本包保留了该版本 `dsh-pet` 的全部桌面宠物能力（待机呼吸、随机动作、屏幕漫游、点击 Q 弹、拖拽甩抛、碎碎念、对话与余额），并新增与 `dsh-wallpaper-engine` 的 `pet-link` 联动演出；未安装 `dsh-wallpaper-engine` 或关闭联动开关时，仅运行基线快照的桌宠功能。

| 能力 | 说明 |
| --- | --- |
| 🎬 **九段专属演出** | 走位、蓄力、后拉、踢腿、被弹飞、落地、抓绳、哈气、半身转向——全部为联动单独制作 |
| 🧠 **按段计时** | 每段动作按固定时长推进（与旧版内置实现同源），不依赖素材是否播完，节奏稳定可预期 |
| 🔒 **动画白名单锁** | 联动执行期间只放行联动点播的动画；碎碎念、随机链、点击、拖拽等**其它动画一律不插队** |
| 🖥️ **双端感知** | `display` 为 both 时只操控网页端那只；单端激活时操控那一端（含桌面独立窗口） |
| 💬 **原生气泡** | 走 `/broadcast` 让宠物自己说话，样式与位置与本体一致，可带表情包 |
| 🎛️ **49 个可调参数** | 走位时长、贴边比例、下拉距离、缓动、气泡时间线……全部面板可视化调，改完即时生效 |

### 兼容基线

| 项目 | 值 |
| --- | --- |
| 基于上游 `dsh-pet` | [`PC2005-cloud/dsh-pet@3ec5f5f`](https://github.com/PC2005-cloud/dsh-pet/commit/3ec5f5f)（2026-10-30） |
| 本包版本 | `0.4.2`（2026-11-26） |
| 联动的 DSHWE 版本 | `dsh-plugin-wallpaper-engine >= 1.4.2`（`pet-link`） |
| 依赖的 `link` 协议版本 | `link.version = 4`（不匹配时自动回落原生吉祥物） |
| 兼容声明的 DSH 版本 | `0.2.2-rc.4` / `0.2.2-rc.5` / `0.2.3-alpha.2` |
| 上次同步上游 | `2026-10-30`（`3ec5f5f`；另按 issue 摘取 `46b51e0` / `8306e18` 兼容修复） |
| 维护策略 | 按 issue 驱动同步上游，不承诺定期节奏 |

> [!TIP]
> **路径与共存说明**：
> - 运行期数据目录沿用历史路径 `~/.dsh/dsh-pet-dshwe`（历史路径，请勿改名，以免影响既有用户配置及 DSHWE `pet-link` 的运行态探测）；HTTP 路由前缀与 Cordis 服务名分别为 `/dsh-pet-dshwe-7340` 与 `petApiDshwe`。
> - 支持与官方 `dsh-pet` 共存安装：客户端插槽、侧栏标签、快捷键与字典命名空间均已隔离；若斜杠命令 `/balance`、`/pet`、`/chat` 已被占用，将自动降级注册为 `/balance-dshwe`、`/pet-dshwe`、`/chat-dshwe`。

## 🚀 快速安装

### 作为 DSH 插件

```bash
# 在 DSH profile 里安装
dsh plugin add dshpet-dshwe
```

或从本地源码构建（开发用）：

```bash
git clone https://github.com/Fish-under-sea/dshpet-dshwe.git
cd dshpet-dshwe
pnpm install --frozen-lockfile
npm run build   # 构建客户端、宿主、桌面共享核心与类型声明到 lib/
```

### 配合 DSHWE 联动使用

1. 安装联动方 [`dsh-wallpaper-engine`](https://github.com/elysia395/dsh-wallpaper-engine)（含 `pet-link` 模块）
2. 在 WE 的 **设置 → 扩展模块** 里打开「桌面宠物联动」开关
3. 保存后宠物即接管；关掉开关则立刻退回原版行为

> [!IMPORTANT]
> 联动依赖 `pet-link` 的桥接能力（能力版本 ≥ 4）。运行时版本过旧会在 WE 面板提示 `runtime-too-old`，升级本插件即可。

## 📖 三段联动与参数面板

### 三段联动演出

1. **① 拉出侧边栏**：`走位贴边 → 蓄力预备 → 后拉 → 侧边栏展开 → 等待关闭 → 回程原位`。宠物从当前位置走到屏幕右缘（用 `handRightRatio` 精确对齐手部边缘），拽开侧边栏；**等待期间动画锁会主动放开**，宠物不会僵着。
2. **② 抓绳吉祥物**：`走到绳下 → 手指尖对准绳顶 → 跳抓 → 下拉 → 脱手落地 → 侧栏展开`。按原片「双手最高处 x=312、指尖 y=36」对准绳顶，下拉弹回并展开侧栏。
3. **③ 彩蛋：踢腿与弹飞**：`踢腿 → 被弹飞（原生物理抛掷 + 三段回弹）→ 落地气泡 → 侧栏展开`。

### 参数面板

所有参数都在 WE 的「桌面宠物联动」面板里，**改完即时生效**并持久化到浏览器本地：

| 分组 | 关键参数 | 作用 |
| --- | --- | --- |
| **贴边** | `handRightRatio`、`edgeGapPx` | 右手横向位置比例 / 与屏幕边缘间距。**比值越大越靠左**（`center = W − size×(ratio−0.5)`） |
| **走位** | `sidebarWalkMs`、`followSpeed` | 走位总时长 / 跟随速度 |
| **逻辑二** | `mascotTopOffsetPx`、`mascotRopeDownPx` | 抓绳站位的头顶偏移（正=往下）/ 吉祥物下拉距离 |
| **彩蛋** | `egg1FlingPx`、`egg1FlingMs` | 弹飞距离与时长 |
| **气泡** | `bubbleTiming` | 气泡出现/隐藏的锚点时间线（按段偏移毫秒） |

> [!TIP]
> `handRightRatio` 刻度为每 `0.01 ≈ 4.6px`（宠物尺寸 462 时）。实测「通用-右侧螃蟹步」可视右界为 **`0.597`**，取该值时宠物右缘与屏幕右缘误差为 0 像素。

## 🛠️ 素材与目录结构

| 类型 | 数量 | 说明 |
| --- | --- | --- |
| 联动动画 | 9 段 | `assets/webm/*-dshwe.webm`，640×360，命名即动画名 |
| 表情包 | 5 张 | `assets/memes/*.png`，由气泡的 `image` 字段引用 |

动画与表情已打包在包内，无需额外注入工具；宿主通过 `assets/config.jsonc` 的 `animations.events.DSHWE` 池识别。

```text
dshpet-dshwe/
├── assets/
│   ├── config.jsonc        # 动画池与表情池登记（DSHWE 池在此）
│   ├── webm/               # 118 个动画（含 9 段联动专属）
│   └── memes/              # 32 张表情（含 5 张联动专用）
├── src/
│   ├── client/             # 渲染端：宠物本体、动画链、联动控制面
│   └── host/               # 宿主端：/anim、/position、/broadcast 等路由
└── lib/                    # 构建产物（client.js 等）
```

## 🤝 致谢、改动记录与许可

| 角色 | 项目 | 说明 |
| --- | --- | --- |
| 原始作者 | [**PC2005-cloud/dsh-pet**](https://github.com/PC2005-cloud/dsh-pet) | 桌面宠物本体、动画链、宿主路由、素材体系 |
| 联动方 | [**elysia395/dsh-wallpaper-engine**](https://github.com/elysia395/dsh-wallpaper-engine) | `pet-link` 桥接、侧栏控制、吉祥物、参数面板 |
| 本 fork | [**Fish-under-sea/dshpet-dshwe**](https://github.com/Fish-under-sea/dshpet-dshwe) | 联动演出、白名单动画锁、按段计时、双端感知 |

原始 README 完整保留在 [README.upstream.md](README.upstream.md)，未作任何删改。

<details>
<summary>展开查看本 fork 相对上游 3ec5f5f 的主要改动</summary>

- 新增 9 段联动动画与 5 张联动表情，并登记进 `animations.events.DSHWE` 池
- 新增 `link.surface`（显示端解析）与 `link.allowedAnim`（动画白名单）两个控制面字段
- 动画链支持「来源标记」：区分联动点播与自主动画，锁只拦后者
- 段推进改为固定时长（与旧版内置实现 `petLinkDrain` 的 `readyAt` 口径一致）
- 补齐与官方 `dsh-pet` 的共存隔离（客户端插槽、侧栏标签、字典命名空间与斜杠命令自动降级）
- 新增构建期与发布前守卫：强制校验 `lib/client.js` 注册 ID、`cordis.patch.yml` 与 `package.json#name` 一致
- 兼容 DSH `0.2.3-alpha.2`：桌面 Helper 站点鉴权入口双路径解析、`webServer.getOrigin()` 跟随、`loader.await()` 启动竞态防护及 `peerDependencies` 兼容范围扩展
- 修复碎碎念在联动执行期间抢动画、上锁时暂停画面导致「动画被锁住」等问题

</details>

沿用上游 **MIT** 许可，详见 [LICENSE](LICENSE)。
