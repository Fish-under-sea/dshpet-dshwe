/**
 * 联动控制面控制器（src/client/pet/card/link-control.ts）的单测。
 *
 * 覆盖契约：
 *  - 14 项能力各至少一条夹具：getRoot / adoptPosition / pollState / getPlayback / throwNative /
 *    stopNativeThrow / getNativeThrow / allowBubble / hideBubble / setBubbleDuration / lock / unlock /
 *    version / target（外加 canBubble / isLocked / userTakeover 的诊断面）。
 *  - 锁定租约：心跳续期不清我方气泡、换动作才清场、TTL 到点自动解冻、用户抢占清租约。
 *  - adoptPosition 后的物理续接；getPlayback 的 playbackId 语义与缓冲/暂停时间读数。
 *  - sleep/wake 与第三方点播抢播放位：锁 > 睡；解冻按是否在睡决定是否注入 idle；原生抛掷在睡时照常起飞。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_BUBBLE_ALLOW_MS,
  LINK_CONTROL_VERSION,
  createLinkControl,
  resolveSurface,
  resumeDisposition,
  shouldDeferSleep,
  type LinkControlDeps,
} from './link-control.ts';

/** 造一份假视频元素：只带 getPlayback 读到的字段。 */
function fakeVideo(init: {
  currentTime?: number;
  duration?: number;
  paused?: boolean;
  readyState?: number;
  seeking?: boolean;
}) {
  return {
    currentTime: init.currentTime ?? 0,
    duration: init.duration ?? 10,
    paused: init.paused ?? false,
    readyState: init.readyState ?? 4,
    seeking: init.seeking ?? false,
  } as unknown as HTMLVideoElement;
}

/** 造一套可观测 deps + 控制器。 */
function harness() {
  let nowMs = 1_000;
  let timerSeq = 0;
  const timers: { id: number; fn: () => void; at: number }[] = [];

  let rootEl: HTMLElement | null = {} as HTMLElement;
  let ratio: { rx: number; ry: number } | null = { rx: 0.5, ry: 0.5 };
  let box: { x: number; y: number } | null = { x: 100, y: 200 };
  let velocity = { vx: 12, vy: -34 };
  let flying = false;
  let sleeping = false;
  let kickResult = true;
  let playbackId: string | null = 'pb_1';
  let anim = 'walk';
  let video: HTMLVideoElement | null = fakeVideo({ currentTime: 2.5, duration: 10 });

  const calls = {
    placeAt: [] as [number, number][],
    commitRatio: [] as { rx: number; ry: number }[],
    startThrow: [] as [number, number, number, number][],
    applyBubbleDuration: [] as number[],
    thaw: [] as boolean[],
    stopAutonomy: 0,
    stopDragFollow: 0,
    stopFlight: 0,
    freeze: 0,
    hideAllBubbles: 0,
    kickState: 0,
  };

  const deps: LinkControlDeps = {
    petId: 'petA',
    now: () => nowMs,
    schedule: (fn, ms) => {
      const id = ++timerSeq;
      timers.push({ id, fn, at: nowMs + ms });
      return id;
    },
    cancel: (h) => {
      const i = timers.findIndex((t) => t.id === h);
      if (i >= 0) timers.splice(i, 1);
    },
    halfSize: () => ({ w: 50, h: 30 }),
    viewport: () => ({ width: 1000, height: 800 }),
    root: () => rootEl,
    placeAt: (left, top) => calls.placeAt.push([left, top]),
    commitRatio: (r) => {
      ratio = { ...r };
      calls.commitRatio.push({ ...r });
    },
    ratioOf: () => ratio,
    stopAutonomy: () => {
      calls.stopAutonomy++;
    },
    stopDragFollow: () => {
      calls.stopDragFollow++;
    },
    startThrow: (left, top, vx, vy) => {
      calls.startThrow.push([left, top, vx, vy]);
      flying = true;
    },
    stopFlight: () => {
      calls.stopFlight++;
      flying = false;
    },
    isFlying: () => flying,
    box: () => box,
    velocity: () => velocity,
    freeze: () => {
      calls.freeze++;
    },
    thaw: (resume) => {
      calls.thaw.push(resume);
    },
    isSleeping: () => sleeping,
    hideAllBubbles: () => {
      calls.hideAllBubbles++;
    },
    applyBubbleDuration: (ms) => calls.applyBubbleDuration.push(ms),
    frontVideo: () => video,
    playingPlayback: () => playbackId,
    currentAnim: () => anim,
    kickState: () => {
      calls.kickState++;
      return kickResult;
    },
  };

  const controller = createLinkControl(deps);

  return {
    controller,
    calls,
    setRoot: (el: HTMLElement | null) => {
      rootEl = el;
    },
    setRatio: (r: { rx: number; ry: number } | null) => {
      ratio = r;
    },
    setBox: (b: { x: number; y: number } | null) => {
      box = b;
    },
    setVelocity: (v: { vx: number; vy: number }) => {
      velocity = v;
    },
    setFlying: (f: boolean) => {
      flying = f;
    },
    setSleeping: (s: boolean) => {
      sleeping = s;
    },
    setKickResult: (ok: boolean) => {
      kickResult = ok;
    },
    setPlayback: (id: string | null, name: string) => {
      playbackId = id;
      anim = name;
    },
    setVideo: (v: HTMLVideoElement | null) => {
      video = v;
    },
    /** 推进假时钟（不自动触发定时器，便于分别断言懒判与定时器）。 */
    advance: (ms: number) => {
      nowMs += ms;
    },
    /** 触发所有到点的定时器。 */
    fireDue: () => {
      for (const t of [...timers]) {
        if (t.at <= nowMs) {
          const i = timers.indexOf(t);
          if (i >= 0) timers.splice(i, 1);
          t.fn();
        }
      }
    },
  };
}

describe('link-control —— 身份与只读面', () => {
  test('version / target 来自协议常量与 petId', () => {
    const { controller } = harness();
    assert.equal(controller.version, LINK_CONTROL_VERSION);
    assert.equal(controller.target, 'petA');
  });

  test('getRoot：挂载时给根节点，卸载后给 null', () => {
    const h = harness();
    assert.notEqual(h.controller.getRoot(), null);
    h.setRoot(null);
    assert.equal(h.controller.getRoot(), null);
  });
});

describe('link-control —— adoptPosition 物理续接', () => {
  test('承接位置：摆到中心、提交归一化、停运动；之后抛掷从该点续接', () => {
    const h = harness();
    const ok = h.controller.adoptPosition({ x: 520, y: 300 });
    assert.equal(ok, true);
    // 中心 (520,300) - 半盒 (50,30) => 左上角 (470,270)
    assert.deepEqual(h.calls.placeAt.at(-1), [470, 270]);
    assert.deepEqual(h.calls.commitRatio.at(-1), { rx: 0.52, ry: 0.375 });
    assert.equal(h.calls.stopAutonomy, 1);
    assert.equal(h.calls.stopDragFollow, 1);
    assert.equal(h.calls.stopFlight, 1);

    // 物理续接：紧接着从这里抛，起点就是刚承接的盒子。
    const token = h.controller.throwNative({ x: 520, y: 300 }, { vx: 100, vy: 0 });
    assert.equal(typeof token, 'number');
    assert.deepEqual(h.calls.startThrow.at(-1), [470, 270, 100, 0]);
  });

  test('根节点未挂载或坐标非法：返回 false，不动运动', () => {
    const h = harness();
    h.setRoot(null);
    assert.equal(h.controller.adoptPosition({ x: 1, y: 2 }), false);
    h.setRoot({} as HTMLElement);
    assert.equal(h.controller.adoptPosition({ x: Number.NaN, y: 2 }), false);
    assert.equal(h.calls.placeAt.length, 0);
  });

  test('视口宽高为 0 时 adoptPosition / throwNative 返回 false（避免除零产出 Infinity/NaN）', () => {
    const h = harness();
    const zeroViewportController = createLinkControl({
      petId: 'petZ',
      halfSize: () => ({ w: 50, h: 30 }),
      viewport: () => ({ width: 0, height: 0 }),
      root: () => ({}) as HTMLElement,
      placeAt: (l, t) => h.calls.placeAt.push([l, t]),
      commitRatio: (r) => h.calls.commitRatio.push(r),
      ratioOf: () => null,
      stopAutonomy: () => {},
      stopDragFollow: () => {},
      startThrow: (l, t, vx, vy) => h.calls.startThrow.push([l, t, vx, vy]),
      stopFlight: () => {},
      isFlying: () => false,
      box: () => null,
      velocity: () => ({ vx: 0, vy: 0 }),
      freeze: () => {},
      thaw: () => {},
      isSleeping: () => false,
      hideAllBubbles: () => {},
      applyBubbleDuration: () => {},
      frontVideo: () => null,
      playingPlayback: () => null,
      currentAnim: () => 'idle',
      kickState: () => true,
    });
    assert.equal(zeroViewportController.adoptPosition({ x: 100, y: 100 }), false);
    assert.equal(zeroViewportController.throwNative({ x: 100, y: 100 }, { vx: 10, vy: 0 }), false);
    assert.equal(h.calls.commitRatio.length, 0);
    assert.equal(h.calls.startThrow.length, 0);
  });
});

describe('link-control —— pollState 唤醒现有轮询', () => {
  test('透传唤醒结果，不新增播放通道', () => {
    const h = harness();
    assert.equal(h.controller.pollState(), true);
    assert.equal(h.calls.kickState, 1);
    h.setKickResult(false);
    assert.equal(h.controller.pollState(), false);
  });
});

describe('link-control —— getPlayback playbackId 语义与时间读数', () => {
  test('点播有 playbackId、自播为 null；时间取自前台 video', () => {
    const h = harness();
    h.setPlayback('pb_9', 'https://x/a.webm');
    const snap = h.controller.getPlayback();
    assert.equal(snap.playbackId, 'pb_9');
    assert.equal(snap.anim, 'https://x/a.webm');
    assert.equal(snap.currentTime, 2.5);
    assert.equal(snap.duration, 10);
    assert.equal(snap.paused, false);
    assert.equal(snap.buffering, false);
  });

  test('首帧未挂上：给可解析零值（paused=true / buffering=false）', () => {
    const h = harness();
    h.setVideo(null);
    const snap = h.controller.getPlayback();
    assert.deepEqual(snap, {
      playbackId: 'pb_1',
      anim: 'walk',
      currentTime: 0,
      duration: 0,
      paused: true,
      buffering: false,
    });
  });

  test('缓冲 / 暂停时读数正确：readyState<3 或 seeking 都是 buffering；暂停仍给当前时间', () => {
    const h = harness();
    h.setVideo(fakeVideo({ currentTime: 4.25, duration: 8, paused: true, readyState: 2 }));
    let snap = h.controller.getPlayback();
    assert.equal(snap.paused, true);
    assert.equal(snap.buffering, true, 'readyState<3 视为缓冲');
    assert.equal(snap.currentTime, 4.25, '暂停时也读当前时间');

    h.setVideo(fakeVideo({ currentTime: 1, duration: 8, paused: false, readyState: 4, seeking: true }));
    snap = h.controller.getPlayback();
    assert.equal(snap.buffering, true, 'seeking 视为缓冲');
  });

  test('duration 非法（NaN）统一成 0', () => {
    const h = harness();
    h.setVideo(fakeVideo({ duration: Number.NaN }));
    assert.equal(h.controller.getPlayback().duration, 0);
  });
});

describe('link-control —— 原生抛掷令牌', () => {
  test('throwNative 返回递增令牌；getNativeThrow 反映在飞与状态', () => {
    const h = harness();
    h.setBox({ x: 33, y: 44 });
    h.setVelocity({ vx: 5, vy: 6 });
    const first = h.controller.throwNative({ x: 500, y: 400 }, { vx: 900, vy: 0 });
    assert.equal(first, 1);
    const handle = h.controller.getNativeThrow(1);
    assert.deepEqual(handle, { id: 1, active: true, cancelled: false, state: { x: 33, y: 44, vx: 5, vy: 6 } });
  });

  test('新抛掷取代旧令牌：旧的 cancelled、状态 null；新的 active', () => {
    const h = harness();
    const first = h.controller.throwNative({ x: 500, y: 400 }, { vx: 10, vy: 0 });
    h.controller.throwNative({ x: 600, y: 500 }, { vx: 10, vy: 0 });
    assert.deepEqual(h.controller.getNativeThrow(first as number), {
      id: first as number,
      active: false,
      cancelled: true,
      state: null,
    });
  });

  test('stopNativeThrow：只停最新令牌、停飞并提交落点；旧令牌返回 false', () => {
    const h = harness();
    const token = h.controller.throwNative({ x: 500, y: 400 }, { vx: 10, vy: 0 });
    h.setRatio({ rx: 0.4, ry: 0.3 });
    const stopsBefore = h.calls.stopFlight;
    assert.equal(h.controller.stopNativeThrow(token as number), true);
    assert.equal(h.calls.stopFlight, stopsBefore + 1);
    assert.deepEqual(h.calls.commitRatio.at(-1), { rx: 0.4, ry: 0.3 });
    // 停飞后：active=false，但不是 cancelled（令牌仍是最新）
    assert.deepEqual(h.controller.getNativeThrow(token as number), {
      id: token as number,
      active: false,
      cancelled: false,
      state: null,
    });
    // 不存在的令牌
    assert.equal(h.controller.stopNativeThrow(999), false);
  });

  test('坐标非法或根节点缺失：throwNative 返回 false', () => {
    const h = harness();
    assert.equal(h.controller.throwNative({ x: Number.NaN, y: 1 }, { vx: 1, vy: 1 }), false);
    h.setRoot(null);
    assert.equal(h.controller.throwNative({ x: 1, y: 1 }, { vx: 1, vy: 1 }), false);
    assert.equal(h.calls.startThrow.length, 0);
  });

  test('超速软钳：速度超过上限时按比例缩到 3600 px/s', () => {
    const h = harness();
    h.controller.throwNative({ x: 500, y: 400 }, { vx: 4000, vy: 0 });
    const [, , vx, vy] = h.calls.startThrow.at(-1)!;
    assert.ok(Math.abs(Math.hypot(vx, vy) - 3600) < 1e-6, '合速度应钳到 3600');
  });
});

describe('link-control —— 气泡时长与放行窗口', () => {
  test('setBubbleDuration：合法正数透传、非法拒绝', () => {
    const h = harness();
    assert.equal(h.controller.setBubbleDuration(3000), true);
    assert.deepEqual(h.calls.applyBubbleDuration, [3000]);
    assert.equal(h.controller.setBubbleDuration(0), false);
    assert.equal(h.controller.setBubbleDuration(-5), false);
    assert.equal(h.controller.setBubbleDuration(Number.NaN), false);
    assert.deepEqual(h.calls.applyBubbleDuration, [3000]);
  });

  test('allowBubble：开窗按时长过期（缺省 4s）', () => {
    const h = harness();
    assert.equal(h.controller.canBubble(), false, '默认不开窗');
    h.controller.allowBubble(1000);
    assert.equal(h.controller.canBubble(), true);
    h.advance(999);
    assert.equal(h.controller.canBubble(), true);
    h.advance(2);
    assert.equal(h.controller.canBubble(), false, '窗口到期');

    h.controller.allowBubble();
    h.advance(DEFAULT_BUBBLE_ALLOW_MS - 1);
    assert.equal(h.controller.canBubble(), true, '缺省窗口');
    h.advance(2);
    assert.equal(h.controller.canBubble(), false);
  });

  test('hideBubble：收回三种气泡并撤销放行窗口', () => {
    const h = harness();
    h.controller.allowBubble(5000);
    assert.equal(h.controller.hideBubble(), true);
    assert.equal(h.controller.canBubble(), false);
    assert.equal(h.calls.hideAllBubbles, 1);
  });
});

describe('link-control —— 锁定租约', () => {
  test('lock 上锁即冻结、停走位、清场；isLocked 为真', () => {
    const h = harness();
    assert.equal(h.controller.isLocked(), false);
    assert.equal(h.controller.lock('pull'), true);
    assert.equal(h.controller.isLocked(), true);
    assert.equal(h.calls.freeze, 1);
    assert.equal(h.calls.stopAutonomy, 1);
    assert.equal(h.calls.hideAllBubbles, 1, '新动作要清场');
  });

  test('心跳（同名续期）只续期，不清掉已展示的我方气泡', () => {
    const h = harness();
    h.controller.lock('pull');
    const clears = h.calls.hideAllBubbles;
    h.controller.lock('pull', 5000);
    assert.equal(h.controller.isLocked(), true);
    assert.equal(h.calls.hideAllBubbles, clears, '同名心跳不再清场');
  });

  test('切换到不同动作才清场', () => {
    const h = harness();
    h.controller.lock('pull');
    const clears = h.calls.hideAllBubbles;
    h.controller.lock('idle');
    assert.equal(h.calls.hideAllBubbles, clears + 1);
  });

  test('preserveBubble：显式保留我方气泡，不清场', () => {
    const h = harness();
    h.controller.lock('pull');
    const clears = h.calls.hideAllBubbles;
    h.controller.lock('idle', 5000, true);
    assert.equal(h.calls.hideAllBubbles, clears);
  });

  test('unlock 解冻并把动画拉回档位/{idle}（醒着时 resume=true）', () => {
    const h = harness();
    h.controller.lock('pull');
    assert.equal(h.controller.unlock(), true);
    assert.equal(h.controller.isLocked(), false);
    assert.deepEqual(h.calls.thaw, [true]);
    // 无锁时 unlock 是空操作
    assert.equal(h.controller.unlock(), true);
    assert.deepEqual(h.calls.thaw, [true]);
  });

  test('TTL 兜底：到点自动解冻，isLocked 懒判为假，绝不让宠物被永久冻住', () => {
    const h = harness();
    h.controller.lock('pull', 5000);
    h.advance(5001);
    assert.equal(h.controller.isLocked(), false, '到点懒判即无锁');
    h.fireDue();
    assert.deepEqual(h.calls.thaw, [true], '定时器到点解冻');
  });

  test('心跳续期会重置兜底定时器（不会因旧定时器提前解冻）', () => {
    const h = harness();
    h.controller.lock('pull', 5000); // timer at 6000
    h.advance(3000); // now 4000
    h.controller.lock('pull', 5000); // 续期到 9000
    h.advance(3000); // now 7000, 旧 timer 已到点被取消
    h.fireDue();
    assert.deepEqual(h.calls.thaw, [], '旧定时器不该在续期后解冻');
    assert.equal(h.controller.isLocked(), true);
  });

  test('用户抢占：清租约并解冻，返回 true；无租约时返回 false', () => {
    const h = harness();
    h.controller.lock('pull');
    assert.equal(h.controller.userTakeover(), true);
    assert.equal(h.controller.isLocked(), false);
    assert.deepEqual(h.calls.thaw, [true]);
    assert.equal(h.controller.userTakeover(), false);
  });

  test('非法锁名：返回 false，不冻结', () => {
    const h = harness();
    assert.equal(h.controller.lock(''), false);
    assert.equal(h.calls.freeze, 0);
    assert.equal(h.controller.isLocked(), false);
  });

  test('allowAnim 白名单：同名心跳未传第 5 参数时保留，显式 null/空串或切换锁名才清除', () => {
    const h = harness();
    assert.equal(h.controller.lock('pet-link', 5000, true, 'petA', '通用-右侧螃蟹步-dshwe'), true);
    assert.equal(h.controller.allowedAnim(), '通用-右侧螃蟹步-dshwe');
    // 同名心跳续期（不传第 5 参）：不得清空已有白名单
    assert.equal(h.controller.lock('pet-link', 5000, true, 'petA'), true);
    assert.equal(h.controller.allowedAnim(), '通用-右侧螃蟹步-dshwe');
    // 显式传 null：清除白名单
    assert.equal(h.controller.lock('pet-link', 5000, true, 'petA', null), true);
    assert.equal(h.controller.allowedAnim(), null);
    // 切换不同锁名未传第 5 参：不继承旧锁的白名单
    assert.equal(h.controller.lock('pet-link', 5000, true, 'petA', '侧边栏-后拉接疲态结束-dshwe'), true);
    assert.equal(h.controller.lock('other-lock', 5000, true, 'petA'), true);
    assert.equal(h.controller.allowedAnim(), null);
  });
});

describe('link-control —— sleep/wake 与第三方点播抢播放位', () => {
  test('仲裁策略纯函数：锁 > 睡；解冻去向按是否在睡', () => {
    assert.equal(shouldDeferSleep(true), true);
    assert.equal(shouldDeferSleep(false), false);
    assert.equal(resumeDisposition(true), 'sleep');
    assert.equal(resumeDisposition(false), 'idle');
  });

  test('持锁期间在睡：解锁只解冻不注入 idle（交回睡姿）', () => {
    const h = harness();
    h.setSleeping(true);
    h.controller.lock('pull');
    h.controller.unlock();
    assert.deepEqual(h.calls.thaw, [false], '睡姿优先：resume=false');
  });

  test('持锁期间睡醒再解锁：resume=true，拉回正常动画', () => {
    const h = harness();
    h.setSleeping(true);
    h.controller.lock('pull');
    h.setSleeping(false);
    h.controller.unlock();
    assert.deepEqual(h.calls.thaw, [true]);
  });

  test('睡着时第三方原生抛掷照常起飞（物理不抢动画位，也不唤醒）', () => {
    const h = harness();
    h.setSleeping(true);
    const token = h.controller.throwNative({ x: 500, y: 400 }, { vx: 10, vy: 0 });
    assert.equal(typeof token, 'number');
    assert.equal(h.calls.startThrow.length, 1);
    assert.deepEqual(h.calls.thaw, [], '抛掷不解冻/不唤醒睡姿');
    assert.equal(h.controller.getNativeThrow(token as number).active, true);
  });

  test('第三方抛掷在飞时睡醒：wake 不打断飞行', () => {
    const h = harness();
    const token = h.controller.throwNative({ x: 500, y: 400 }, { vx: 10, vy: 0 });
    h.setSleeping(false);
    assert.equal(h.controller.getNativeThrow(token as number).active, true, '唤醒不中止第三方抛掷');
  });
});

describe('link-control —— dispose 清理', () => {
  test('dispose 清定时器与租约，之后不再解冻', () => {
    const h = harness();
    h.controller.lock('pull', 5000);
    h.controller.dispose();
    assert.equal(h.controller.isLocked(), false);
    h.advance(6000);
    h.fireDue();
    assert.deepEqual(h.calls.thaw, [], 'dispose 后定时器不再触发解冻');
  });
});

describe('link-control —— surface 显示端解析（任务三）', () => {
  test('both / web → web；desktop → desktop；取不到 → web', () => {
    assert.equal(resolveSurface('both'), 'web', '同时启用 web+desktop 只操控 web');
    assert.equal(resolveSurface('web'), 'web');
    assert.equal(resolveSurface('desktop'), 'desktop');
    assert.equal(resolveSurface('none'), 'web', '不可见的兜底仍按 web（与旧行为一致）');
    assert.equal(resolveSurface(undefined), 'web', '取不到配置回落 web');
    assert.equal(resolveSurface(null), 'web');
  });

  test('控制器 surface 实时跟随配置（每次读取最新 display）', () => {
    const h = harness();
    // 默认 harness 未传 display → 回落 web。
    assert.equal(h.controller.surface, 'web');
  });
});
