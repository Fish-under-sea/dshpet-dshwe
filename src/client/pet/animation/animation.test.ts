/**
 * 自播动画链（src/client/pet/animation/animation.ts）的契约测试：假 video、假素材加载器、假 fetch。
 *
 * 四条契约：防重命中仍回 playing；换源会丢弃被新切换覆盖的迟到加载；
 * 首帧就位才翻前台并上报 playing；冻结与打断如实回 cancelled（且只回一次）。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { createOwnAnimation, type OwnAnimation, type OwnAnimationDeps } from './animation.ts';
import { createAnimationFlow } from '../card/animation-flow.ts';
import type { AssetHandlers, AssetLoader } from './asset-loader.ts';
import type { EndedCue } from './cues.ts';
import type { ReportableStatus } from '../../../shared/playback.ts';
import type { Animations } from '../../../shared/types.ts';

/** 假 video：只实现动画链用到的成员。 */
class FakeVideo {
  loop = true;
  muted = false;
  autoplay = false;
  playsInline = false;
  src = '';
  onended: ((event: Event) => void) | null = null;
  onerror: (() => void) | null = null;
  style: Record<string, string> = {};
  paused = true;
  listeners = new Map<string, Array<(event: Event) => void>>();
  playCalls = 0;
  loadCalls = 0;
  private readonly classes = new Set<string>();

  classList = {
    add: (name: string) => this.classes.add(name),
    remove: (name: string) => this.classes.delete(name),
    contains: (name: string) => this.classes.has(name),
  };

  addEventListener(type: string, listener: (event: Event) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: (event: Event) => void): void {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      list.filter((entry) => entry !== listener),
    );
  }

  /** 触发一次事件（模拟浏览器派发）。 */
  fire(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ currentTarget: this } as unknown as Event);
    }
  }

  play(): Promise<void> {
    this.playCalls += 1;
    this.paused = false;
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
  }

  load(): void {
    this.loadCalls += 1;
  }
}

/** 假素材加载器：手动决定每次 load 的结局。 */
class FakeLoader implements AssetLoader {
  requests: Array<{ url: string; handlers: AssetHandlers }> = [];
  released: string[] = [];
  aborts = 0;

  load(url: string, handlers: AssetHandlers): void {
    this.requests.push({ url, handlers });
  }

  abortAll(): void {
    this.aborts += 1;
  }

  release(objectUrl: string): void {
    this.released.push(objectUrl);
  }
}

const animations = {
  idle: ['idle1'],
  turn: ['turn1'],
  drag: ['drag1'],
  clicks: ['click1'],
  moves: { default: {}, actions: [] },
  categories: [],
  events: { workStatus: [['ws-run-a', 'ws-run-b']], balance: ['bal1'] },
} as unknown as Animations;

/** 装配一套依赖：两只假 video、假加载器、记录回执与判定。 */
function harness(overrides: Partial<OwnAnimationDeps> = {}) {
  const videoA = new FakeVideo();
  const videoB = new FakeVideo();
  const loader = new FakeLoader();
  const reports: Array<{ id: string; status: ReportableStatus; reason?: string }> = [];
  const ended: EndedCue[] = [];
  const ready: HTMLVideoElement[] = [];
  let currentAnim = 'idle1';
  let workState: string | null = null;
  let dragging = false;
  let cleared = 0;
  const deps: OwnAnimationDeps = {
    videoA: () => videoA as unknown as HTMLVideoElement,
    videoB: () => videoB as unknown as HTMLVideoElement,
    cfg: () => ({ id: 'pet-1', assetRoot: 'duck', animations }),
    currentAnim: () => currentAnim,
    workStatus: () => (workState === null ? null : ({ state: workState } as never)),
    facing: () => 'left',
    report: (id, status, reason) => reports.push({ id, status, reason }),
    clearCuePlayback: () => {
      cleared += 1;
    },
    onFrontReady: (el) => ready.push(el),
    onEnded: (cue) => ended.push(cue),
    isDragging: () => dragging,
    initiallyFrozen: false,
    loader,
  };
  const anim: OwnAnimation = createOwnAnimation({ ...deps, ...overrides });
  return {
    anim,
    videoA,
    videoB,
    loader,
    reports,
    ended,
    ready,
    get cleared() {
      return cleared;
    },
    setCurrentAnim: (name: string) => {
      currentAnim = name;
    },
    setWorkState: (state: string | null) => {
      workState = state;
    },
    setDragging: (value: boolean) => {
      dragging = value;
    },
  };
}

describe('createOwnAnimation —— 换源与回执', () => {
  test('普通换源：目标槽位挂上 blob 地址并 load', () => {
    const h = harness();
    h.anim.switchTo('idle1', true, null);
    const [request] = h.loader.requests;
    assert.ok(request.url.includes('/thumb/duck/idle1'), request.url);
    request.handlers.onObjectUrl('blob:1');
    // 首次换源写的是后台槽位 B。
    assert.equal(h.videoB.src, 'blob:1');
    assert.equal(h.videoB.loadCalls, 1);
  });

  test('首帧就位：翻前台、开始播放并回 playing', async () => {
    const h = harness();
    h.anim.switchTo('idle1', true, 'pb-1');
    h.loader.requests[0].handlers.onObjectUrl('blob:1');
    h.videoB.fire('loadeddata');
    // playing 回执挂在 play() 的微任务上：只有兑现才代表确实开始出画。
    await Promise.resolve();
    assert.equal(h.videoB.classList.contains('is-front'), true);
    assert.equal(h.videoB.playCalls, 1);
    assert.deepEqual(h.reports, [{ id: 'pb-1', status: 'playing', reason: undefined }]);
    assert.equal(h.ready.length, 1, '就位后要通知组件补 Q 弹与走位');
    assert.equal(h.anim.frontVideo(), h.videoB);
  });

  test('防重命中：上一次换源还挂着时重复请求，不重新取素材但如实回 playing', () => {
    const h = harness();
    h.anim.switchTo('idle1', true, 'pb-1');
    // 首帧还没到就又来了同一条请求（点播编号随 state 变化会再驱动一次 effect）。
    h.reports.length = 0;
    h.anim.switchTo('idle1', true, 'pb-2');
    assert.equal(h.loader.requests.length, 1, '同一段已在播，不该再取一次素材');
    assert.deepEqual(h.reports, [{ id: 'pb-2', status: 'playing', reason: undefined }]);
  });

  test('被新切换覆盖的迟到加载：拿到的地址立即释放，不写进元素', () => {
    const h = harness();
    h.anim.switchTo('idle1', true, null);
    const first = h.loader.requests[0];
    h.anim.switchTo('turn1', true, null);
    const second = h.loader.requests[1];
    first.handlers.onObjectUrl('blob:stale');
    assert.deepEqual(h.loader.released, ['blob:stale'], '迟到的那份必须释放');
    second.handlers.onObjectUrl('blob:fresh');
    assert.equal(h.videoB.src, 'blob:fresh');
  });

  test('素材加载失败：点播回 failed，且释放挂起的换源', () => {
    const h = harness();
    h.anim.switchTo('idle1', true, 'pb-1');
    h.loader.requests[0].handlers.onError(new Error('HTTP 404'));
    assert.deepEqual(h.reports, [{ id: 'pb-1', status: 'failed', reason: 'asset-load' }]);
    // 释放后再切同一段不会被防重挡住。
    h.anim.switchTo('idle1', true, null);
    assert.equal(h.loader.requests.length, 2);
  });

  test('点播编号消费一次：switchTo 会通知组件清掉它', () => {
    const h = harness();
    h.anim.switchTo('idle1', true, 'pb-1');
    assert.equal(h.cleared, 1);
    h.anim.switchTo('idle1', true, null);
    assert.equal(h.cleared, 1, '没有点播编号就不该再清');
  });

  test('url 形态：一次性交接，用完整地址而不拼路由', () => {
    const h = harness();
    h.anim.setCueUrl('https://example.com/a.webm');
    h.anim.switchTo('https://example.com/a.webm', true, null);
    assert.equal(h.loader.requests[0].url, 'https://example.com/a.webm');
  });
});

describe('createOwnAnimation —— 播完与冻结', () => {
  test('播完先回 ended，再按动画池给判定', () => {
    const h = harness();
    h.anim.switchTo('idle1', true, 'pb-1');
    h.loader.requests[0].handlers.onObjectUrl('blob:1');
    h.videoB.fire('loadeddata');
    h.setCurrentAnim('idle1');
    const cue = h.anim.handleEnded({ currentTarget: h.videoB } as unknown as Event);
    assert.deepEqual(h.reports[h.reports.length - 1], { id: 'pb-1', status: 'ended', reason: undefined });
    assert.deepEqual(cue, { kind: 'random' });
  });

  test('后台元素的 ended 一律丢弃', () => {
    const h = harness();
    const cue = h.anim.handleEnded({ currentTarget: h.videoA } as unknown as Event);
    assert.deepEqual(cue, { kind: 'ignore' });
  });

  test('拖拽中不推进动画链（但回执照旧）', () => {
    const h = harness();
    h.anim.switchTo('idle1', true, 'pb-1');
    h.loader.requests[0].handlers.onObjectUrl('blob:1');
    h.videoB.fire('loadeddata');
    h.setDragging(true);
    const cue = h.anim.handleEnded({ currentTarget: h.videoB } as unknown as Event);
    assert.deepEqual(cue, { kind: 'ignore' });
    assert.deepEqual(h.reports[h.reports.length - 1], { id: 'pb-1', status: 'ended', reason: undefined });
  });

  test.skip('冻结：暂停自主播出的前台（已停用：该拦截会连桥接段一起拦掉，改由源头封堵）', () => {
    const h = harness();
    // 不带点播编号 = 自主来源：冻结要把它停住。外部点播的放行见下方专项用例。
    h.anim.switchTo('idle1', true, null);
    h.loader.requests[0].handlers.onObjectUrl('blob:1');
    h.videoB.fire('loadeddata');
    const frozen = h.anim.setFrozen(true);
    assert.deepEqual(frozen, { kind: 'frozen' });
    assert.equal(h.videoB.paused, true, '冻结要把自主前台暂停');
    assert.equal(h.anim.isFrozen(), true);
    assert.deepEqual(h.anim.setFrozen(false), { kind: 'resumed' });
    assert.equal(h.anim.setFrozen(false), null, '没翻转就不该再报');
  });

  test('冻结期间播完不推进', () => {
    const h = harness();
    h.anim.setFrozen(true);
    assert.deepEqual(h.anim.handleEnded(undefined), { kind: 'ignore' });
  });

  test('dispose：中断在途素材并释放已建地址', () => {
    const h = harness();
    h.anim.switchTo('idle1', true, null);
    h.loader.requests[0].handlers.onObjectUrl('blob:1');
    h.anim.dispose();
    assert.equal(h.loader.aborts, 1);
    assert.deepEqual(h.loader.released, ['blob:1']);
  });
});

/**
 * 任务一：锁/冻结只拦宠物自主动画，不得拦外部点播（POST /anim 发来的动作）。
 *
 * 曾经的坑：上锁那一刻 `setFrozen(true)` 会无条件 `frontVideo().pause()` 并把正在播的点播
 * 回成 `cancelled`。如果这时前台恰好是桥接层刚点起来的一段动作，这段动作就停在半路
 * （「播一半消失」）。现在冻结只对自主来源生效，外部来源完整放行。
 */
// 冻结语义（对齐旧版白名单锁 `petLinkAnimLock`）：
//   · 上锁瞬间**暂停当前播放**（无论来源），并把本轮记成 cancelled；
//   · 之后**新发起**的换源按白名单放行：`allowAnim` 给了就只准播那一段；
//     没给（旧逻辑）则放行"发起时已经冻结"的那些（= 桥接在锁后 POST /anim 的动作）。
describe('createOwnAnimation —— 冻结暂停当前 + 白名单放行外部点播', () => {
  test('上锁只设冻结标记，不暂停画面、不把当前段记 cancelled', async () => {
    const h = harness();
    // cuePlaybackId 非空 = 外部点播。
    h.anim.switchTo('seg-kick', true, 'pb-ext');
    h.loader.requests[0].handlers.onObjectUrl('blob:ext');
    h.videoB.fire('loadeddata');
    await Promise.resolve();
    assert.equal(h.anim.frontVideo(), h.videoB);
    // ⚠️ 上锁**不能**暂停画面：桥接层是"先上锁、再点播"，pause 掉前台视频后
    // 紧接着的新段复用同一元素，会一直僵在 paused（用户："动画被锁住了"）。
    assert.deepEqual(h.anim.setFrozen(true), { kind: 'frozen' });
    assert.equal(h.videoB.paused, false, '外部段不得被暂停（否则新段僵住）');
    assert.deepEqual(
      h.reports,
      [{ id: 'pb-ext', status: 'playing', reason: undefined }],
      '不得把当前段记成 cancelled（它在正常播放）',
    );
    assert.equal(h.anim.isFrozen(), true, '冻结状态本身要生效（自主链继续被拦）');
  });

  test('冻结期间外部点播仍能连续换源、每段都真正开播', async () => {
    const h = harness();
    h.anim.setFrozen(true);
    // 第一段
    h.anim.switchTo('seg-1', true, 'pb-1');
    h.loader.requests[0].handlers.onObjectUrl('blob:1');
    h.videoB.fire('loadeddata');
    await Promise.resolve();
    assert.equal(h.anim.frontVideo(), h.videoB);
    assert.equal(h.videoB.playCalls, 1, '第一段必须开播');
    // 第二段（后台槽 A）
    h.anim.switchTo('seg-2', true, 'pb-2');
    h.loader.requests[1].handlers.onObjectUrl('blob:2');
    h.videoA.fire('loadeddata');
    await Promise.resolve();
    assert.equal(h.anim.frontVideo(), h.videoA, '第二段仍要换到前台');
    assert.equal(h.videoA.playCalls, 1, '第二段必须开播');
    // 两段都报过 playing，最后一条是第二段。
    assert.deepEqual(
      h.reports.map((r) => r.id + ':' + r.status),
      ['pb-1:playing', 'pb-1:cancelled', 'pb-2:playing'],
    );
  });

  test.skip('冻结期间到达的自主换源不升前台（已停用：见上条）', () => {
    const h = harness();
    h.anim.setFrozen(true);
    // 发起时未锁、加载途中被锁：这是自主来源（无点播编号）。
    h.anim.switchTo('idle1', true, null);
    h.loader.requests[0].handlers.onObjectUrl('blob:1');
    h.videoB.fire('loadeddata');
    assert.equal(h.anim.frontVideo(), h.videoA, '自主换源不得升前台');
    assert.equal(h.videoB.classList.contains('is-front'), false, '自主换源不得抢前台标记');
    assert.equal(h.videoB.playCalls, 0, '自主换源不得开播');
  });

  test('冻结仍拦自主候选：pickNext 不掷骰、不换源', () => {
    // 用一个最小 hub 直接走动画流的自主入口，确认冻结时它整拍丢弃。
    let setAnimCalls = 0;
    let bumpSeqCalls = 0;
    const hub = {
      ownAnim: { isFrozen: () => true },
      cfg: () => ({ id: 'pet-1', animationWeights: {}, fixedEnabled: false }),
      anims: () => ({
        idle: ['idle1'],
        turn: ['turn1'],
        drag: [],
        clicks: [],
        moves: { default: {}, actions: [] },
        categories: [],
        events: {},
      }),
      card: {
        animRef: { current: 'idle1' },
        facingRef: { current: 'left' },
        state: { facing: 'left' },
        actions: {
          setAnim: () => {
            setAnimCalls += 1;
          },
          setOnce: () => {},
          bumpSeq: () => {
            bumpSeqCalls += 1;
          },
          setFacing: () => {},
        },
      },
      tryWalk: () => undefined,
      stopMotion: () => {},
      sleeping: () => false,
      bubble: {},
    } as unknown as Parameters<ReturnType<typeof createAnimationFlow>>[0];
    const useAnimationFlow = createAnimationFlow({ useRef: <T>(initial: T) => ({ current: initial }) });
    const flow = useAnimationFlow(hub as never, null);
    flow.pickNext();
    assert.equal(setAnimCalls, 0, '冻结时自主随机链不得换源');
    assert.equal(bumpSeqCalls, 0, '冻结时自主随机链不得推进序号');
  });
});
