/**
 * 宠物页面的时间常量：气泡展示时长与 /state 轮询节奏。
 * 都写成具名常量而不是散在调用点：气泡时长与动画生命周期解耦，轮询间隔决定空闲时的请求频率。
 * @module dsh-pet-dshwe/src/client/pet/timings
 */

/** 余额与工作状态气泡的默认展示时长（ms），与动画生命周期解耦。 */
export const BUBBLE_DURATION_MS = 10 * 1000;

/**
 * 当前生效的气泡展示时长（ms）。
 *
 * 联动控制面 `petApiDshwe.link.setBubbleDuration(ms)` 可临时改写它：旧内置版是在运行时覆盖、
 * 刷新即丢；这里做成页面级可变值，气泡的所有停留定时器都经 {@link bubbleDurationMs} 现读，
 * 因此在任意时刻设一次就对后续所有气泡生效（默认值始终是 {@link BUBBLE_DURATION_MS}，不改时逐字同旧行为）。
 */
let bubbleDurationOverride: number = BUBBLE_DURATION_MS;

/**
 * 读当前生效的气泡展示时长（ms）。
 *
 * @returns 已设置的有效覆盖值；未设置时为默认 {@link BUBBLE_DURATION_MS}。
 */
export function bubbleDurationMs(): number {
  return bubbleDurationOverride;
}

/**
 * 设置气泡展示时长。只接受有限正数；非法值不改动当前值。
 *
 * @param ms - 新的展示时长（ms）。
 * @returns 是否接受；`false` = 入参非法、当前值保持不变。
 */
export function setBubbleDurationMs(ms: number): boolean {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return false;
  bubbleDurationOverride = ms;
  return true;
}

/** 恢复默认气泡时长；测试与卸载复位用。
 * @internal */
export function resetBubbleDuration(): void {
  bubbleDurationOverride = BUBBLE_DURATION_MS;
}

/** `/state` 长轮询的挂起时长（ms）：空闲时约 1 请求/秒，有变化宿主立刻返回。 */
export const STATE_WAIT_MS = 1000;

/** 老宿主或请求失败时的轮询间隔（ms）；不退避会变成忙等。 */
export const STATE_FALLBACK_MS = 1000;
