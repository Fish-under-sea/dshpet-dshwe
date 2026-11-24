# M2 联动控制面：14 项私有能力 → `petApiDshwe.link` 正式服务

> 状态：完成；日期 2026-10-30；范围 `repo-dsh-pet-dshwe`（浏览器半侧），不改 pet-link、不改动画素材。

## 0. 一句话

把旧内置版挂在 `window` 上的私有控制面（14 个方法）升级为 `ctx.provide('petApiDshwe')` 下的正式分组 `link.*`：**模块级注册表 + 每只宠物一份实例控制器**，挂载登记、卸载摘除，不再挂任何 window 全局；每个方法都有单测，并显式覆盖 lock 租约/用户抢占、adoptPosition 物理续接、getPlayback 的 playbackId 语义与缓冲/暂停读数、以及 sleep/wake 与第三方点播抢播放位。

## 1. 结构

```
ctx.provide('petApiDshwe', {
  getState, menuEvents, pose, progress,   // 上游兼容面（同形保留）
  link: <LinkFacade>                       // 新增联动扩展面（本里程碑）
})
```

- `client/link.ts`：页面级**注册表 + 门面**。`registerLink(petId, controller)` / `linkController(petId?)`；门面 `createLinkFacade()` 每个方法在**调用那一刻**按 `petId`（缺省主实例）解析控制器，所以宠物卡挂载/卸载无需重建门面。
- `client/pet/card/link-control.ts`：**纯控制器** `createLinkControl(deps)`。DOM / 运动 / 冻结 / 气泡 / 播放 / 轮询全部经 `deps` 注入，不 import React、不碰 window，因此可脱离浏览器单测。
- `client/pet/card/runtime.ts`：装配根用真实驱动拼 `deps`，在挂载 effect 里登记控制器、卸载 effect 里 `dispose()` 并摘除；`liveRef.releaseLock` 先交还 page 租约再走宿主锁。
- `client/state-kick.ts` + `pet/state-poll.ts`：`pollState()` 的唤醒链路——唤醒即**中止在挂的长轮询并立即重发**，不新增播放/状态通道。

无 `window.__dsh*` 全局：14 项能力全部走服务 + 实例，grep 判据见 §5。

## 2. 旧能力 → 新方法 → 判据

旧 14 项来自旧内置版 `packages/pet` 暴露的私有门面（蓝本 `patch-pet-client.mjs` 的 `__dshPetCtl`），方法名/语义保持一致以便 pet-link 迁移。

| #   | 旧私有能力                            | 新 `link.*`                                   | 语义要点                                                                              | 单测（`link-control.test.ts`）                                         |
| --- | ------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| 1   | `getRoot()`                           | `getRoot(petId?)`                             | 返回宠物根节点（逐帧贴边/跟随锚点）；卸载后 `null`                                    | `getRoot：挂载时给根节点，卸载后给 null`                               |
| 2   | `adoptPosition(point)`                | `adoptPosition(point, petId?)`                | 摆到中心→写 DOM→提交归一化→停运动；之后物理从该点续接                                 | `承接位置：…之后抛掷从该点续接`                                        |
| 3   | `pollState()`                         | `pollState(petId?)`                           | 唤醒现有 /state 轮询（中止在挂长轮询并重发），返回是否唤醒                            | `pollState`＋`state-poll.test.ts` 集成用例                             |
| 4   | `getPlayback()`                       | `getPlayback(petId?)`                         | `{playbackId,anim,currentTime,duration,paused,buffering}`；playbackId 非空=第三方点播 | `点播有 playbackId…` / `缓冲/暂停时读数正确` / `首帧未挂上…`           |
| 5   | `throwNative(point, velocity)`        | `throwNative(point, velocity, petId?)`        | 走原生物理抛掷，返回令牌；超速软钳 3600px/s                                           | `throwNative 返回递增令牌` / `超速软钳`                                |
| 6   | `stopNativeThrow(id)`                 | `stopNativeThrow(id, petId?)`                 | 只停最新令牌，停飞并提交落点                                                          | `stopNativeThrow：只停最新令牌…`                                       |
| 7   | `getNativeThrow(id)`                  | `getNativeThrow(id, petId?)`                  | `{id,active,cancelled,state}`；旧令牌 cancelled                                       | `新抛掷取代旧令牌…`                                                    |
| 8   | `allowBubble(ms)`                     | `allowBubble(ms?, petId?)`                    | 开「允许气泡」窗口（缺省 4s）                                                         | `allowBubble：开窗按时长过期`                                          |
| 9   | `hideBubble()`                        | `hideBubble(petId?)`                          | 收回三种气泡并撤销放行窗口                                                            | `hideBubble：收回三种气泡并撤销放行窗口`                               |
| 10  | `setBubbleDuration(ms)`               | `setBubbleDuration(ms, petId?)`               | 设气泡展示时长（有限正数），落到 `timings.bubbleDurationMs()`                         | `setBubbleDuration：合法正数透传、非法拒绝`                            |
| 11  | `lock(name, ttlMs?, preserveBubble?)` | `lock(name, ttlMs?, preserveBubble?, petId?)` | page 租约：冻结+停走位+清场；同名心跳续期不清气泡；TTL 兜底自动解冻                   | `lock 上锁即冻结…` / `心跳…不清气泡` / `TTL 兜底…` / `preserveBubble…` |
| 12  | `unlock()`                            | `unlock(petId?)`                              | 解租约并解冻；醒着拉回档位/idle，睡着交回睡姿                                         | `unlock 解冻…` / `持锁期间在睡：解锁只解冻…`                           |
| 13  | `version`                             | `link.version`（getter）                      | 协议版本常量 `LINK_CONTROL_VERSION=4`                                                 | `version / target …`                                                   |
| 14  | `target`                              | `link.target`（getter）                       | 目标宠物 id（无控制器时 `null`）                                                      | `version / target …`                                                   |

附加诊断面（非 14 项，供测试/装配根）：`isLocked()`、`canBubble()`、`userTakeover()`、`dispose()`。

## 3. sleep/wake 与第三方点播抢播放位（显式覆盖）

上游 2026-10-30 新增睡觉状态。仲裁口径：**锁（第三方接管）> 睡**。

- 纯策略函数（可单测）：`shouldDeferSleep(locked)`（持锁则延迟睡觉叶子）、`resumeDisposition(sleeping)`（解冻去向：`sleep`/`idle`）。
- 运行时：持锁期间到来的 `sleep` 叶子由装配根暂存在 `deferredSleepRef`，**不**立即 `applySleep`；`unlock`/用户抢占时若仍在睡则补应用，否则回工作档位或 idle。
- `throwNative` 是纯物理、不抢动画位：睡着时照常起飞，不唤醒睡姿；wake 不打断在飞的第三方抛掷。
- 与宿主 `/state` 的 `lock` 叶子互不冲突：page 租约只冻结本实例；宿主叶子驱动的 `lock-freeze` 仍管跨进程占用。

对应用例：`link-control.test.ts` 的 `sleep/wake 与第三方点播抢播放位` 5 条 + `link-control —— dispose 清理`。

## 4. 兼容面（保留）

`petApiDshwe` 仍提供 `getState` / `menuEvents` / `pose` / `progress`，形状不变；`link` 是**新增**字段，老消费者探测到没有 `link` 即视为旧版本。

## 5. 无 window 全局残留（grep 判据）

```
# 期望：无输出（退出码 1 = 无匹配）
rg -n "__dshWePetCtl|__dshPetCtl|__dshPetLock|__dshPetBubbleLock|__dshPetCtrls" src/client
```

同一判据也固化成了单测：`src/client/link.test.ts` 的 `无 window 全局残留（grep 判据）`（递归扫 `src/client` 非测试文件，命中即失败），并断言 `app.ts` 通过 `createLinkFacade()` 暴露 `link`。

## 6. 验证

| 项                                | 结果                                                                              |
| --------------------------------- | --------------------------------------------------------------------------------- |
| 浏览器半侧单测 `src/client/**`    | 468 / 468 pass                                                                    |
| 共享层单测 `src/shared/**`        | 348 / 348 pass                                                                    |
| 本里程碑新增单测                  | 49 条（link-control 32 + link 9 + state-kick 3 + timings 3 + state-poll 2）       |
| 各 link 方法夹具                  | 14 项全覆盖（见 §2）                                                              |
| 模块导入（strip-types 语法/依赖） | runtime / link / link-control / state-poll / multi / app / bubble-slots 全部 `OK` |

> 说明：本机沙箱 `node --test` 的默认「每文件一个子进程」会被 `spawn EPERM` 拒绝，故用 `--test-isolation=none` 在同进程跑；此外本机当前 `node_modules` 缺 `zod/@deepseek-ai/*/rolldown` 等宿主侧依赖，`src/host`、`src/standalone`、`src/app` 的**若干**测试文件会 `ERR_MODULE_NOT_FOUND`——与本次改动无关（这些文件未触碰，导入的第三方包缺失属环境问题）。在依赖齐全的环境下 `npm test` 预期全绿，仅剩的 23 条失败均为沙箱 `child_process spawn / whoami.exe EPERM`（M1 已逐类解释）。

## 7. 改动文件

新增：

- `src/client/pet/card/link-control.ts`、`link-control.test.ts`
- `src/client/link.ts`、`link.test.ts`
- `src/client/state-kick.ts`、`state-kick.test.ts`
- `src/client/pet/state-poll.test.ts`
- `src/client/pet/playback-snapshot.ts`
- `src/client/pet/timings.test.ts`

修改：

- `src/client/pet/card/runtime.ts`（装配控制器 + 注册/摘除 + 用户抢占 + sleep 延迟）
- `src/client/pet/card/bubble-slots.ts`（`hideAll()`；停留定时器改读可变气泡时长）
- `src/client/pet/timings.ts`（可变气泡时长 `bubbleDurationMs()`）
- `src/client/pet/state-poll.ts`（唤醒中止）、`src/client/pet/multi.ts`（透传 signal）
- `src/shared/state.ts`（`fetchState` 可选 `signal`）
- `src/client/progress.ts`（进度读数复用 `playback-snapshot`，与 `getPlayback` 同口径）
- `src/client/app.ts`（`ctx.provide(..., { link: createLinkFacade() })`）

非目标遵守：未改 `pet-link`；未改任何动画素材。
