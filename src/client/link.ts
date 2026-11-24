/**
 * 联动控制面的页面级注册表与对外门面：Cordis 服务 `petApiDshwe.link` 的实体。
 *
 * 为什么是注册表 + 门面，而不是把控制器直接 provide：
 *  - 控制器由每只 PetCard 在挂载时创建（持有那个实例的 DOM / 运动 / 动画链），卸载时必须能精确摘除；
 *  - 同页可能有多只宠物，门面按 `petId`（缺省取主实例）路由到具体控制器；
 *  - 门面本身是模块级单例，随插件加载/卸载存在，不依赖任何一只宠物的生命周期。
 *
 * 只做登记与转发：不含任何判定（判定在 link-control），也不挂 window 全局。
 * @module dsh-pet-dshwe/src/client/link
 */
import type {
  DisplaySurface,
  LinkPlayback,
  LinkPoint,
  LinkThrowHandle,
  LinkVelocity,
  PetLinkController,
} from './pet/card/link-control.ts';

/** petId → 控制器；PetCard 挂载时登记、卸载时摘除。 */
const controllers = new Map<string, PetLinkController>();

/** 主实例 id：第一个登记的那只；它的控制器给无参调用兜底。 */
let primaryId: string | null = null;

/**
 * 登记一只宠物的控制器。
 *
 * @param petId - 宠物 id。
 * @param controller - 该实例的联动控制器。
 * @returns 摘除函数；重复调用无害，且只摘自己那一份（重挂载不误删新实例）。
 */
export function registerLink(petId: string, controller: PetLinkController): () => void {
  controllers.set(petId, controller);
  if (primaryId === null || primaryId === petId) primaryId = petId;
  return () => {
    if (controllers.get(petId) === controller) controllers.delete(petId);
    if (primaryId === petId) primaryId = controllers.keys().next().value ?? null;
  };
}

/**
 * 取某只（或缺省主实例）的控制器。
 *
 * @param petId - 宠物 id；省略时取主实例。
 * @returns 控制器；没登记时为 `null`（消费者据此判定「运行时不在这页 / 版本过旧」）。
 */
export function linkController(petId?: string): PetLinkController | null {
  if (typeof petId === 'string' && petId !== '') return controllers.get(petId) ?? null;
  if (primaryId !== null) return controllers.get(primaryId) ?? null;
  return controllers.values().next().value ?? null;
}

/** 本页已登记的宠物 id 列表（诊断 / 测试用）。 */
export function linkTargets(): string[] {
  return [...controllers.keys()];
}

/** 清空注册表；测试用，让每个用例从不含控制器的页面开始。 */
export function resetLink(): void {
  controllers.clear();
  primaryId = null;
}

/** `petApiDshwe.link` 的对外形状：每项按 `petId`（末位可选参数）路由到具体控制器。 */
export interface LinkFacade {
  /** 控制面协议版本；没有控制器时为 `0`。 */
  readonly version: number;
  /** 目标宠物 id；没有控制器时为 `null`。 */
  readonly target: string | null;
  /** 本页宠物实际生效的显示端；没有控制器时回落 `'web'`。 */
  readonly surface: DisplaySurface;
  /** 宠物根节点。 */
  getRoot(petId?: string): HTMLElement | null;
  /** 承接位置。 */
  adoptPosition(point: LinkPoint, petId?: string): boolean;
  /** 唤醒一次 /state 轮询。 */
  pollState(petId?: string): boolean;
  /** 读播放进度；没有控制器时为 `null`。 */
  getPlayback(petId?: string): LinkPlayback | null;
  /** 原生物理抛掷。 */
  throwNative(point: LinkPoint, velocity: LinkVelocity, petId?: string): number | false;
  /** 停止指定令牌的抛掷。 */
  stopNativeThrow(id: number, petId?: string): boolean;
  /** 读某次抛掷状态；没有控制器时为 `null`。 */
  getNativeThrow(id: number, petId?: string): LinkThrowHandle | null;
  /** 允许气泡窗口。 */
  allowBubble(ms?: number, petId?: string): boolean;
  /** 收回气泡。 */
  hideBubble(petId?: string): boolean;
  /** 设置气泡时长。 */
  setBubbleDuration(ms: number, petId?: string): boolean;
  /** 上独占租约（第 5 参可选动画白名单）。 */
  lock(name: string, ttlMs?: number, preserveBubble?: boolean, petId?: string, allowAnim?: string | null): boolean;
  /** 解租约。 */
  unlock(petId?: string): boolean;
  /** 当前租约的白名单动画名；无锁或不限制时为 `null`。 */
  allowedAnim(petId?: string): string | null;
  /** 此刻是否持锁。 */
  isLocked(petId?: string): boolean;
}

/**
 * 造对外门面：所有方法在调用这一刻才解析控制器，因此登记/摘除之后无需重建门面。
 *
 * @returns 可直接 `ctx.provide('petApiDshwe', { ..., link })` 的门面单例。
 */
export function createLinkFacade(): LinkFacade {
  return {
    get version() {
      return linkController()?.version ?? 0;
    },
    get target() {
      return linkController()?.target ?? null;
    },
    get surface(): DisplaySurface {
      // 没有控制器（运行时不在本页）时按网页端回落：这是本页的既有语义。
      return linkController()?.surface ?? 'web';
    },
    getRoot: (petId) => linkController(petId)?.getRoot() ?? null,
    adoptPosition: (point, petId) => linkController(petId)?.adoptPosition(point) ?? false,
    pollState: (petId) => linkController(petId)?.pollState() ?? false,
    getPlayback: (petId) => linkController(petId)?.getPlayback() ?? null,
    throwNative: (point, velocity, petId) => linkController(petId)?.throwNative(point, velocity) ?? false,
    stopNativeThrow: (id, petId) => linkController(petId)?.stopNativeThrow(id) ?? false,
    getNativeThrow: (id, petId) => linkController(petId)?.getNativeThrow(id) ?? null,
    allowBubble: (ms, petId) => linkController(petId)?.allowBubble(ms) ?? false,
    hideBubble: (petId) => linkController(petId)?.hideBubble() ?? false,
    setBubbleDuration: (ms, petId) => linkController(petId)?.setBubbleDuration(ms) ?? false,
    lock: (name, ttlMs, preserveBubble, petId, allowAnim) =>
      linkController(petId)?.lock(name, ttlMs, preserveBubble, petId, allowAnim) ?? false,
    unlock: (petId) => linkController(petId)?.unlock() ?? false,
    allowedAnim: (petId) => linkController(petId)?.allowedAnim() ?? null,
    isLocked: (petId) => linkController(petId)?.isLocked() ?? false,
  };
}
