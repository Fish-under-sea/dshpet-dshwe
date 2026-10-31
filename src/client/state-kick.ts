/**
 * `/state` 轮询的「唤醒」通道：让同页控制面 `link.pollState()` 能立刻催一次现有轮询，
 * 而不新增第二条播放/状态通道。
 *
 * 为什么单独一个模块：轮询循环在 `pet/multi` 装配、控制面在 `pet/card/link-control` 装配，
 * 两者不在同一条 import 链上。这里只放一个页面级单例回调，谁装了轮询谁登记，谁要唤醒谁调用。
 *
 * 不变量：没装轮询时 `requestStateKick()` 返回 `false`（不假装成功）；一次唤醒只催一发。
 * @module dsh-pet-dshwe/src/client/state-kick
 */

/** 当前轮询循环登记的唤醒函数；`null` = 本页还没起轮询。 */
let kicker: (() => void) | null = null;

/**
 * 登记/注销轮询唤醒函数（唯一调用点是 `pet/multi` 的轮询 effect）。
 *
 * @param fn - 唤醒函数；传 `null` 注销。
 */
export function installStateKicker(fn: (() => void) | null): void {
  kicker = fn;
}

/**
 * 请求唤醒一次现有轮询。
 *
 * @returns 是否真的唤醒了（`false` = 本页还没起轮询）。
 */
export function requestStateKick(): boolean {
  if (kicker === null) return false;
  kicker();
  return true;
}

/** 清空唤醒登记；测试用。 */
export function resetStateKick(): void {
  kicker = null;
}
