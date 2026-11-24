/**
 * 联动控制面（`petApiDshwe.link`）的纯控制器：把旧内置版私有门面的 14 项能力
 * 从「挂在 window 上的裸函数」升级成一个可单测、可注册、卸载即摘除的实例。
 *
 * 设计边界：
 *  - 本模块**不碰 React、不碰 window 全局**：所有 DOM / 运动 / 冻结 / 气泡 / 播放读写都经 {@link LinkControlDeps} 注入，
 *    这样锁定租约、原生抛掷令牌、播放读数、用户抢占、睡觉仲裁都能脱离浏览器断言。
 *  - 装配根（`pet/card/runtime.ts`）用真实驱动拼出 deps，并在挂载时把控制器登记进页面注册表（`client/link.ts`）。
 *  - 语义以旧补丁 `patch-pet-client.mjs` 的控制面为准，字段与方法名保持一致，便于 pet-link 迁移。
 *
 * 不变量：
 *  - `lock` 是**页面内租约**，只让本实例冻结自己；不经过宿主 HTTP（宿主侧另有 /state 的 lock 叶子，两者互不冲突）。
 *  - `lock` 必须有 TTL 兜底：调用方忘了 `unlock` 时到点自动解冻，绝不让宠物被永久冻住。
 *  - 睡眠是状态、第三方接管是锁：优先级 **锁 > 睡**。持锁期间到来的睡觉叶子由装配根延迟，解锁后再补。
 * @module dsh-pet-dshwe/src/client/pet/card/link-control
 */

/** 控制面协议版本：4 = 首次把 14 项联动能力做成正式 Cordis 服务。 */
export const LINK_CONTROL_VERSION = 4;

/** 独占租约的默认存活时长（ms）：远长于任何一段素材（最长 ~10.1s），只为兜住「没走到 unlock」的异常路径。 */
export const DEFAULT_LOCK_TTL_MS = 60_000;

/** 「允许气泡」窗口的默认宽度（ms）：宿主 /state 轮询约 1s，广播到气泡显示之间有延迟。 */
export const DEFAULT_BUBBLE_ALLOW_MS = 4_000;

/** 原生抛掷的软钳速度上限（px/s），与旧补丁一致。 */
export const MAX_THROW_SPEED = 3_600;

/** 归一化中心（0..1，相对视口）。 */
export interface LinkPoint {
  x: number;
  y: number;
}

/** 宠物实际生效的显示端：`both` 时只认 `web`，只有单端时认那一端。 */
export type DisplaySurface = 'web' | 'desktop';

/**
 * 由配置的 `display` 解析「实际生效的显示端」。
 *
 * 用户规则：main pet 同时启用 web + desktop 时只允许操控 web（页面内联动本就只存在于网页端）；
 * 只启用单端时操控那一端。取不到配置（旧运行时不传 display）按 `web` 回落，保持既有行为。
 *
 * @param display - 宠物配置里的 display（`web` / `desktop` / `both` / `none`）。
 * @returns `'web'` 或 `'desktop'`。
 */
export function resolveSurface(display: string | undefined | null): DisplaySurface {
  // desktop 只有「仅桌面」这一种情况才走桌面端；both 与 web 都归 web。
  return display === 'desktop' ? 'desktop' : 'web';
}

/** 抛掷初速度（px/s）。 */
export interface LinkVelocity {
  vx: number;
  vy: number;
}

/** 一次原生抛掷的状态读数。 */
export interface LinkThrowState {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** `getNativeThrow(id)` 的返回：某次原生抛掷是否仍在飞、是否被后续抛掷取代、当帧状态。 */
export interface LinkThrowHandle {
  /** 抛掷令牌。 */
  id: number;
  /** 仍在飞（令牌仍是最新且飞行未落定）。 */
  active: boolean;
  /** 已被后续抛掷取代（令牌不再是最新）。 */
  cancelled: boolean;
  /** 当帧位置与速度；不活跃时为 `null`。 */
  state: LinkThrowState | null;
}

/** `getPlayback()` 的返回：与进度注册表同形。 */
export interface LinkPlayback {
  playbackId: string | null;
  anim: string;
  currentTime: number;
  duration: number;
  paused: boolean;
  buffering: boolean;
}

/** 定时器句柄：由注入的 schedule/cancel 决定实际类型。 */
export type LinkTimer = unknown;

/** 控制器依赖：全部用取值函数或稳定引用，避免捕获渲染期的快照。 */
export interface LinkControlDeps {
  /** 本宠物 id。 */
  petId: string;
  /** 配置里的 display 取值（`web`/`desktop`/`both`/`none`）；缺省按 `web` 解析。 */
  display?: () => string | undefined;
  /** 协议版本；缺省 {@link LINK_CONTROL_VERSION}。 */
  version?: number;
  /** 当前时间（ms）；测试注入假时钟。 */
  now?: () => number;
  /** 排一个定时器；缺省用 `window.setTimeout`。 */
  schedule?: (fn: () => void, ms: number) => LinkTimer;
  /** 取消定时器；缺省用 `window.clearTimeout`。 */
  cancel?: (handle: LinkTimer) => void;
  /** 盒半宽半高（px）。 */
  halfSize: () => { w: number; h: number };
  /** 视口尺寸（px）。 */
  viewport: () => { width: number; height: number };
  /** 宠物根节点。 */
  root: () => HTMLElement | null;
  /** 立刻把根节点摆到 left/top（px），并清掉另一侧定位与 transform。 */
  placeAt: (left: number, top: number) => void;
  /** 提交归一化中心，交给 React 重排。 */
  commitRatio: (ratio: { rx: number; ry: number }) => void;
  /** 当前归一化中心（飞行中由 commitLive 持续写回）；无自定义位置时为 `null`。 */
  ratioOf: () => { rx: number; ry: number } | null;
  /** 停自主走位与位置跟随。 */
  stopAutonomy: () => void;
  /** 停拖拽跟随。 */
  stopDragFollow: () => void;
  /** 起飞：从左上角与初速开始一段原生物理飞行。 */
  startThrow: (left: number, top: number, vx: number, vy: number) => void;
  /** 停飞。 */
  stopFlight: () => void;
  /** 是否在飞。 */
  isFlying: () => boolean;
  /** 当前包围盒位置。 */
  box: () => { x: number; y: number } | null;
  /** 最近一帧速度。 */
  velocity: () => LinkVelocity;
  /** 冻结本实例：暂停前台视频并停自主走位。 */
  freeze: () => void;
  /** 解冻；`resume` 为真时把动画拉回档位/idle（睡觉时由调用方传 false，让睡姿自己续播）。 */
  thaw: (resume: boolean) => void;
  /** 此刻是否在睡（含入睡 / 醒来过渡）。 */
  isSleeping: () => boolean;
  /** 收回三种气泡（余额 / 说话 / 工作状态）。 */
  hideAllBubbles: () => void;
  /** 应用气泡展示时长（ms）。 */
  applyBubbleDuration: (ms: number) => void;
  /** 前台 `<video>`。 */
  frontVideo: () => HTMLVideoElement | null;
  /** 正在播的点播编号；自播为 `null`。 */
  playingPlayback: () => string | null;
  /** 当前动画名。 */
  currentAnim: () => string;
  /** 唤醒一次现有 /state 轮询；返回是否真的唤醒。 */
  kickState: () => boolean;
}

/**
 * 睡觉仲裁：持锁期间到来的睡觉叶子要不要延迟。
 *
 * 锁的语义是「把控制权交给第三方」，此刻第三方正在编排，睡觉必须让路——
 * 由装配根先记下叶子，解锁后再补；不在这里做，是为了让策略可单测。
 *
 * @param locked - 是否持有页面内独占租约。
 * @returns `true` = 延迟应用这个睡觉叶子。
 */
export function shouldDeferSleep(locked: boolean): boolean {
  return locked === true;
}

/**
 * 解冻后的去向：还在睡就交回睡姿（不注入 idle），否则回正常档位/idle。
 *
 * @param sleeping - 解冻当刻是否仍在睡。
 * @returns `'sleep'` = 让睡姿继续；`'idle'` = 拉回正常动画。
 */
export function resumeDisposition(sleeping: boolean): 'sleep' | 'idle' {
  return sleeping ? 'sleep' : 'idle';
}

/** 联动控制面：14 项能力的实例面。 */
export interface PetLinkController {
  /** 协议版本。 */
  readonly version: number;
  /** 目标宠物 id。 */
  readonly target: string;
  /** 本宠物实际生效的显示端（由配置 display 解析；`both`/`web` → `'web'`，仅 `desktop` → `'desktop'`）。 */
  readonly surface: DisplaySurface;
  /** 宠物根节点（逐帧贴边 / 跟随的锚点）。 */
  getRoot(): HTMLElement | null;
  /** 承接位置：把宠物摆到给定中心并提交，之后物理从该点续接。 */
  adoptPosition(point: LinkPoint): boolean;
  /** 唤醒一次现有 /state 轮询（不新增播放通道）。 */
  pollState(): boolean;
  /** 读当前播放进度（playbackId / 时间 / 缓冲 / 暂停）。 */
  getPlayback(): LinkPlayback;
  /** 走原生物理抛掷；返回本次令牌，失败返回 `false`。 */
  throwNative(point: LinkPoint, velocity: LinkVelocity): number | false;
  /** 停止指定令牌的原生抛掷；令牌不是最新时返回 `false`。 */
  stopNativeThrow(id: number): boolean;
  /** 读某次原生抛掷的状态。 */
  getNativeThrow(id: number): LinkThrowHandle;
  /** 开一个「允许气泡」窗口。 */
  allowBubble(ms?: number): boolean;
  /** 收回三种气泡并撤销放行窗口。 */
  hideBubble(): boolean;
  /** 设置气泡展示时长。 */
  setBubbleDuration(ms: number): boolean;
  /**
   * 上独占租约并冻结本实例；`preserveBubble` 为真时不收回正在显示的我方气泡。
   * `allowAnim` = **动画白名单**（旧版 `petLinkAnimLock(name)` 同款）：给了就只准播这一段，
   * 其余动画（随机链/点击/拖拽/碎碎念/右键菜单）全部拒绝；不给则只做占用门禁。
   */
  lock(name: string, ttlMs?: number, preserveBubble?: boolean, target?: string, allowAnim?: string | null): boolean;
  /** 解掉租约并解冻（睡觉则交回睡姿）。 */
  unlock(): boolean;
  /** 当前租约的白名单动画名；`null` = 无锁或不限制。 */
  allowedAnim(): string | null;
  /** 此刻是否持有有效租约。 */
  isLocked(): boolean;
  /** 此刻是否在「允许气泡」窗口内（供装配根观察，便于测试窗口到期）。 */
  canBubble(): boolean;
  /** 用户点/拖宠物时的抢占：清租约并解冻（不做停帧，停帧由释放路径处理）。 */
  userTakeover(): boolean;
  /** 卸载清理：清定时器与租约，之后不可再用。 */
  dispose(): void;
}

/** 内部：一份页面内租约。 */
interface Lease {
  name: string;
  expiresAt: number;
  /**
   * **动画白名单**：锁住期间只允许这一段被播放，其余动画（随机链 / 点击 / 拖拽 /
   * 余额 / 工作状态 / 碎碎念 / 右键菜单）一律拒绝。
   *
   * 对齐旧版内置实现 `petLinkAnimLock(name, ttlMs)` 的语义 —— 旧版注释原话：
   * 「锁住期间只允许 `name` 这一段被播放，并拒绝点击/拖拽/随机移动/外来气泡」。
   * `null` = 不限制具体段（只做占用门禁，保持原行为）。
   */
  allowAnim: string | null;
}

/**
 * 造一个联动控制器。
 *
 * @param deps - 注入的 DOM / 运动 / 冻结 / 气泡 / 播放 / 轮询能力。
 * @returns 14 项能力 + 生命周期辅助方法的控制器。
 */
export function createLinkControl(deps: LinkControlDeps): PetLinkController {
  const now = deps.now ?? (() => Date.now());
  const schedule =
    deps.schedule ??
    ((fn: () => void, ms: number) =>
      (globalThis.setTimeout as unknown as (f: () => void, n: number) => LinkTimer)(fn, ms));
  const cancel = deps.cancel ?? ((h: LinkTimer) => (globalThis.clearTimeout as unknown as (t: LinkTimer) => void)(h));

  /** 当前租约；`null` = 没有。 */
  let lease: Lease | null = null;
  /** 租约兜底解冻定时器。 */
  let leaseTimer: LinkTimer | null = null;
  /** 原生抛掷令牌生成器。 */
  let throwSeq = 0;
  /** 最新一次原生抛掷的令牌；`null` = 还没抛过。 */
  let latestThrow: number | null = null;
  /** 「允许气泡」窗口截止时刻（ms）；0 = 未开窗。 */
  let bubbleAllowUntil = 0;
  /** 是否已 dispose。 */
  let disposed = false;

  /** 清租约兜底定时器；重复调用安全。 */
  const clearLeaseTimer = (): void => {
    if (leaseTimer !== null) {
      cancel(leaseTimer);
      leaseTimer = null;
    }
  };

  /** 读当前有效租约；到点但定时器还没跑时按「无锁」处理（懒判，与旧补丁一致）。 */
  const activeLease = (): Lease | null => {
    if (lease === null) return null;
    return now() < lease.expiresAt ? lease : null;
  };

  /** 释放租约并解冻；`fromLease` 由 timer / unlock / 抢占复用。 */
  const releaseLease = (): void => {
    clearLeaseTimer();
    const had = lease !== null;
    lease = null;
    if (!had) return;
    // 睡姿优先：解冻后若还在睡就不注入 idle，让睡姿继续；否则拉回档位/idle。
    deps.thaw(resumeDisposition(deps.isSleeping()) === 'idle');
  };

  /** 排租约兜底：到点若租约仍是这份就释放。 */
  const armLeaseTimer = (ttl: number): void => {
    clearLeaseTimer();
    leaseTimer = schedule(() => {
      leaseTimer = null;
      if (disposed) return;
      const current = lease;
      if (current === null || now() >= current.expiresAt) releaseLease();
    }, ttl);
  };

  const controller: PetLinkController = {
    version: deps.version ?? LINK_CONTROL_VERSION,
    target: deps.petId,
    // 显示端是配置的函数，每次读都取最新值（设置页改了 display 立即生效）。
    get surface(): DisplaySurface {
      return resolveSurface(deps.display?.());
    },
    getRoot: () => deps.root(),

    adoptPosition: (point) => {
      if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
      if (deps.root() === null) return false;
      const half = deps.halfSize();
      const viewport = deps.viewport();
      if (
        !Number.isFinite(viewport.width) ||
        !Number.isFinite(viewport.height) ||
        viewport.width <= 0 ||
        viewport.height <= 0
      ) {
        return false;
      }
      deps.stopDragFollow();
      deps.stopAutonomy();
      deps.stopFlight();
      const left = point.x - half.w;
      const top = point.y - half.h;
      deps.placeAt(left, top);
      deps.commitRatio({ rx: point.x / viewport.width, ry: point.y / viewport.height });
      return true;
    },

    pollState: () => deps.kickState(),

    getPlayback: () => {
      const element = deps.frontVideo();
      const playbackId = deps.playingPlayback();
      const anim = deps.currentAnim();
      if (element === null) {
        return { playbackId, anim, currentTime: 0, duration: 0, paused: true, buffering: false };
      }
      const duration = Number.isFinite(element.duration) && element.duration > 0 ? element.duration : 0;
      return {
        playbackId,
        anim,
        currentTime: element.currentTime,
        duration,
        paused: element.paused,
        buffering: element.readyState < 3 || element.seeking,
      };
    },

    throwNative: (point, velocity) => {
      if (!point || !velocity) return false;
      if (![point.x, point.y, velocity.vx, velocity.vy].every((v) => Number.isFinite(v))) return false;
      if (deps.root() === null) return false;
      const half = deps.halfSize();
      const viewport = deps.viewport();
      if (
        !Number.isFinite(viewport.width) ||
        !Number.isFinite(viewport.height) ||
        viewport.width <= 0 ||
        viewport.height <= 0
      ) {
        return false;
      }
      deps.stopDragFollow();
      deps.stopAutonomy();
      deps.stopFlight();
      const left = point.x - half.w;
      const top = point.y - half.h;
      deps.placeAt(left, top);
      deps.commitRatio({ rx: point.x / viewport.width, ry: point.y / viewport.height });
      const speed = Math.hypot(velocity.vx, velocity.vy);
      const scale = speed > MAX_THROW_SPEED ? MAX_THROW_SPEED / speed : 1;
      const token = ++throwSeq;
      latestThrow = token;
      deps.startThrow(left, top, velocity.vx * scale, velocity.vy * scale);
      return token;
    },

    stopNativeThrow: (id) => {
      if (latestThrow === null || id !== latestThrow) return false;
      deps.stopFlight();
      // 落定位置：把飞行中持续写回的归一化中心正式提交，交给 React 收尾。
      const ratio = deps.ratioOf();
      if (ratio !== null) deps.commitRatio(ratio);
      return true;
    },

    getNativeThrow: (id) => {
      const flying = latestThrow === id && deps.isFlying();
      const box = flying ? deps.box() : null;
      const velocity = flying ? deps.velocity() : null;
      return {
        id,
        active: flying,
        cancelled: id !== latestThrow,
        state: box !== null && velocity !== null ? { x: box.x, y: box.y, vx: velocity.vx, vy: velocity.vy } : null,
      };
    },

    allowBubble: (ms) => {
      const windowMs = Number.isFinite(ms) && (ms as number) > 0 ? (ms as number) : DEFAULT_BUBBLE_ALLOW_MS;
      bubbleAllowUntil = now() + windowMs;
      return true;
    },

    hideBubble: () => {
      bubbleAllowUntil = 0;
      deps.hideAllBubbles();
      return true;
    },

    setBubbleDuration: (ms) => {
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return false;
      deps.applyBubbleDuration(ms);
      return true;
    },

    lock: (name, ttlMs, preserveBubble, _target, allowAnim) => {
      if (typeof name !== 'string' || name === '') return false;
      const ttl = typeof ttlMs === 'number' && Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : DEFAULT_LOCK_TTL_MS;
      const previous = activeLease();
      const sameLease = previous !== null && previous.name === name;
      // 第 5 参 = 动画白名单（旧版 `petLinkAnimLock(name)` 同款）：给了就只准播这一段；
      // 同名心跳续期未传第 5 参（undefined）时保留已有白名单，显式传 null/空串或切换锁名才清除。
      const whitelist =
        allowAnim === undefined
          ? sameLease
            ? previous.allowAnim
            : null
          : typeof allowAnim === 'string' && allowAnim !== ''
            ? allowAnim
            : null;
      lease = { name, expiresAt: now() + ttl, allowAnim: whitelist };
      // 上锁即停自主走位；心跳（同名续期）只续期，不把已经展示的我方气泡清掉。
      deps.stopAutonomy();
      deps.freeze();
      if (preserveBubble !== true && !sameLease) {
        deps.hideAllBubbles();
      }
      armLeaseTimer(ttl);
      return true;
    },

    unlock: () => {
      if (lease === null) return true;
      releaseLease();
      return true;
    },

    isLocked: () => activeLease() !== null,

    /** 当前租约的白名单动画名；`null` = 无锁或不限制（动画链据此决定放行谁）。 */
    allowedAnim: () => activeLease()?.allowAnim ?? null,

    canBubble: () => now() < bubbleAllowUntil,

    userTakeover: () => {
      if (activeLease() === null && lease === null) return false;
      releaseLease();
      return true;
    },

    dispose: () => {
      disposed = true;
      clearLeaseTimer();
      lease = null;
    },
  };

  return controller;
}
