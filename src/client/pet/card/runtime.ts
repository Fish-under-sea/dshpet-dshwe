/**
 * 一张宠物卡的装配根：按固定顺序创建驱动与 hook，再把当帧能力拼成视图输入。
 * 只做接线：不判定（判定在 shared 与各驱动）、不渲染（DOM 在 card-view）、不持有跨卡状态。
 * 装配顺序不能改：动画链早于运动（回调要读走位）、运动早于拖拽（拖拽读飞行）、浮层最后。
 * 必须在渲染期填池：迟绑槽里的驱动实例只在本次渲染内赋值，别处不得写入。
 * @module dsh-pet-dshwe/src/client/pet/card/runtime
 */
import { pick } from '../../../shared/pickers.ts';
import { postAction } from '../../../shared/state.ts';
import { ROUTE_PATH } from '../../../shared/constants.ts';
import { resolveFontPx } from '../../../shared/fonts.ts';
import { makeBalanceBubble, makeWhisperBubble } from '../../bubble.ts';
import { makeTodoBubble } from '../../todo-bubble.ts';
import { petBridge } from '../../settings.ts';
import { playClickSound } from '../click-sound.ts';
import { createMenuActions, type MenuActions } from '../menu-actions.ts';
import { derivePetMetrics, petRootStyle, petStageStyle } from '../motion/geometry.ts';
import { makePlaybackReporter } from '../playback-report.ts';
import { createAnimationFlow } from './animation-flow.ts';
import { createBubbleSlots } from './bubble-slots.ts';
import { createCardAnimation } from './animation.ts';
import { createCardDrag } from './drag.ts';
import { createCardEntry, type CardEntry } from './entry.ts';
import { createCardMotion } from './motion.ts';
import { createCardState } from './state.ts';
import { createCueEffects } from './cue-effects.ts';
import { createLockFreeze } from './lock-freeze.ts';
import { createLinkControl, type PetLinkController } from './link-control.ts';
import { registerLink } from '../../link.ts';
import { setBubbleDurationMs } from '../timings.ts';
import { requestStateKick } from '../../state-kick.ts';
import type { SleepState } from '../../../shared/state.ts';
import type { CardHub } from './hub.ts';
import type { CardLive } from './live.ts';
import type { CardViewProps } from './view.ts';
import type { PetCardProps } from './props.ts';
import type { PetRuntime } from '../types.ts';

/**
 * 造卡片装配根的工厂：组件级单例（气泡、状态、指令、动画流）都在这里建一次。
 *
 * @param rt - 注入的 react 能力。
 * @returns 接收容器 props 的 hook，返回交给 card-view 的渲染输入。
 */
export function createCardRuntime(rt: PetRuntime) {
  const { h, useEffect, useRef, useState } = rt;
  /** 余额气泡：数据与显隐由装配根传入。 */
  const BalanceBubble = makeBalanceBubble({ h, useState, useEffect });
  /** 碎碎念气泡：文本与显隐由装配根传入。 */
  const WhisperBubble = makeWhisperBubble({ h });
  /** 待办气泡：面板本体挂在自己身上，关闭按钮回调装配根。 */
  const TodoBubble = makeTodoBubble({ h, useEffect, useRef });
  /** 四种气泡的单槽：显隐、停留计时与优先级都在这里。 */
  const useBubbleSlots = createBubbleSlots(
    { h, useState, useEffect, useRef },
    { balanceBubble: BalanceBubble, todoBubble: TodoBubble, whisperBubble: WhisperBubble },
  );
  const useCardState = createCardState({ useState, useRef });
  const useLockFreeze = createLockFreeze({ useEffect, useRef });
  const useCueEffects = createCueEffects({ useEffect, useRef });
  const useAnimationFlow = createAnimationFlow({ useRef });
  const useCardAnimation = createCardAnimation({ useEffect, useRef });
  const useCardMotion = createCardMotion({ useEffect, useRef });
  const useCardDrag = createCardDrag({ useRef });
  const useCardEntry = createCardEntry({ useEffect, useRef });

  return function useCardRuntime(props: PetCardProps): CardViewProps {
    const { arena, balance, balanceManual, cfg, lock, lockTick, menuItemsRef, sleep, sleepTick, workStatus } = props;

    // 卡片状态容器：动画、朝向、拖拽态、提示与自定义位置；写入口在 card-state。
    const card = useCardState({
      anim: cfg.animations.idle[0] ?? '',
      corner: cfg.position.corner,
      margin: { x: cfg.position.marginX, y: cfg.position.marginY },
      size: cfg.size,
    });
    const { actions, state } = card;
    const { corner, customPos, dragging, facing, margin, size, tipOn } = state;

    // 驱动实例与跨关注点入口：创建顺序见模块头，填充只在本函数内。
    const liveRef = useRef<CardLive>({} as CardLive);
    const menuActionsRef = useRef<MenuActions | null>(null);
    const entryRef = useRef<CardEntry | null>(null);
    const pendingSquashRef = useRef(false);
    // 联动控制面实例（每只宠物一份）与「持锁期间到来的睡觉叶子」暂存位。
    const linkControlRef = useRef<PetLinkController | null>(null);
    const deferredSleepRef = useRef<SleepState | null>(null);

    // 成品配置与工作状态的最新值：回调晚于状态更新，只能读 ref。
    const cfgRef = useRef(cfg);
    cfgRef.current = cfg;
    const workStatusRef = useRef(workStatus);
    workStatusRef.current = workStatus;

    // DOM 节点：视图挂载后才有值，驱动全部经取值函数读。
    const rootRef = useRef<HTMLDivElement | null>(null);
    const stageRef = useRef<HTMLDivElement | null>(null);
    const videoARef = useRef<HTMLVideoElement | null>(null);
    const videoBRef = useRef<HTMLVideoElement | null>(null);
    const tipRef = useRef<HTMLDivElement | null>(null);

    // 回执在 playback-report.ts：地址、请求体与失败日志都在那里，这里只要一个函数。
    const reportPlayback = makePlaybackReporter({ petId: cfg.id });

    // 尺寸与派生几何；度量系数在 motion/geometry.ts，这里只解构使用。
    const { halfW, halfH, bottomPad, sideAllow } = derivePetMetrics(size);
    // 字号按本宠物尺寸算好注入 root，气泡与悬浮提示读它。
    const fontPx = resolveFontPx(cfg.font, size);
    const petAnims = cfg.animations;

    // 配置变化即时跟随，容器重新合并或设置页保存后触发。
    useEffect(() => {
      actions.setSize(cfg.size);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- setter 稳定，变化原因只有配置尺寸
    }, [cfg.size]);

    useEffect(() => {
      actions.setCorner(cfg.position.corner);
      actions.setMargin({ x: cfg.position.marginX, y: cfg.position.marginY });
      // 改位置是明确的「放这里」：清掉会话内的拖拽位置，让配置重新生效——
      // 这也是设置页把跑出视口的宠物叫回来的通道。只调大小不在此列，不该丢位置。
      actions.setCustomPos(null);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- setter 稳定，变化原因只有这三个位置字段
    }, [cfg.position.corner, cfg.position.marginX, cfg.position.marginY]);

    // 四种气泡的单槽：显隐、停留计时与优先级都在 bubble-slots，这里只喂视图输入。
    const bubbles = useBubbleSlots({
      assetRoot: cfg.assetRoot,
      balance,
      balanceEnabled: cfg.balanceEnabled,
      balanceManual,
      workStatusEnabled: cfg.workStatusEnabled,
      workTerminal: workStatus?.state === 'success' || workStatus?.state === 'error',
    });

    const ownAnim = useCardAnimation({
      card,
      cfgRef,
      live: liveRef,
      lock,
      pendingSquash: pendingSquashRef,
      petId: cfg.id,
      report: reportPlayback,
      setCuePlayback: actions.setCuePlayback,
      videoA: () => videoARef.current,
      videoB: () => videoBRef.current,
      workStatusRef,
      // 白名单锁：锁住时只准播白名单那一段（旧版 petLinkAnimLock 语义）。
      allowedAnim: () => linkControlRef.current?.allowedAnim() ?? null,
    });

    const motion = useCardMotion({
      arena,
      card,
      cfgRef,
      live: liveRef,
      metrics: { bottomPad, halfH, halfW, sideAllow, size },
      moves: petAnims.moves,
      petId: cfg.id,
      root: () => rootRef.current,
      setAnim: actions.setAnim,
      setCustomPos: actions.setCustomPos,
      setOnce: actions.setOnce,
    });

    const drag = useCardDrag({
      bumpSeq: actions.bumpSeq,
      card,
      cfgRef,
      live: liveRef,
      motion,
      pendingSquash: pendingSquashRef,
      root: () => rootRef.current,
      setAnim: actions.setAnim,
      setCustomPos: actions.setCustomPos,
      setDragging: actions.setDragging,
      setOnce: actions.setOnce,
      setTipOn: actions.setTipOn,
      stage: () => stageRef.current,
    });

    // 右键菜单、对话与悬浮提示：动作派发经 ref 转发，避免与 menu-actions 构造期成环。
    const entry = useCardEntry({
      card,
      cfgRef,
      drag,
      live: liveRef,
      menuItemsRef,
      motion,
      runMenuAction: (leaf, playbackId, keepFacing) => menuActionsRef.current?.run(leaf, playbackId, keepFacing),
      showTodo: bubbles.showTodo,
      stage: () => stageRef.current,
      tipRef,
      toggleTodo: bubbles.toggleTodo,
    });
    entryRef.current = entry;

    // 菜单动作派发：依赖运动、拖拽、提示与对话四处入口，所以放在它们之后。
    menuActionsRef.current ??= createMenuActions({
      animations: () => cfgRef.current.animations,
      applyMerged: (merged) => petBridge.reload(merged),
      faceLeft: () => actions.setFacing('left'),
      isFacingRight: () => card.facingRef.current === 'right',
      openChat: () => entryRef.current?.openChat(),
      openTodo: () => entryRef.current?.openTodo(),
      petId: cfg.id,
      playOnce: (anim, playbackId) => {
        actions.setOnce(true);
        actions.setAnim(anim);
        actions.setCuePlayback(playbackId);
      },
      report: reportPlayback,
      resetPosition: () => actions.setCustomPos(null),
      // 睡觉：菜单在点击那一刻就要能拒绝（对话弹窗、待办面板、动作点播都是纯前端行为，宿主拦不到）
      say: (text) => liveRef.current.flow?.speak(text, undefined, undefined, undefined, false),
      locked: () => ownAnim.isFrozen(),
      sleepRefuseTexts: () => cfgRef.current.sleepRefuseTexts ?? [],
      sleeping: () => liveRef.current.flow?.sleeping() ?? false,
      stopMove: motion.stopMove,
      stopThrow: () => motion.flight.stop(),
      tryMove: motion.walk.tryMove,
      warn: (message) => console.warn(message),
    });
    const menuActions = menuActionsRef.current;

    // 占用锁：宿主靠内存持有，渲染端靠 /state 的 pets.<id>.lock 叶子感知。
    // 冻结只挡自播行为；显式指令（say / anim / position / throw）一概不挡，那正是持锁者要保护的内容。
    const lockFreeze = useLockFreeze({
      lock,
      lockTick,
      onFrozen: () => {
        // 光堵随机链不够：它只在动画播完时调用，不暂停会把当前这段播完才停。
        motion.stopMove();
        // 任务状态气泡：锁一生效就收掉，解冻不补亮。
        bubbles.hideWork();
      },
      onResumed: () => {
        // 解冻：非终态工作状态回档位循环，否则回 idle 一次，播完由动画链接回随机链。
        if (liveRef.current.flow?.resumeWorkStatusAnim() ?? false) return;
        if (petAnims.idle.length) {
          actions.setAnim(pick(petAnims.idle, card.animRef.current));
          actions.setOnce(true);
          actions.bumpSeq();
        }
      },
      setFrozen: ownAnim.setFrozen,
    });
    liveRef.current.releaseLock = () => {
      // 用户点/拖接管：先交还页面内 link 租约（它按睡觉与否自行解冻），没有页面租约时才走宿主锁的本地释放。
      const hadLinkLock = linkControlRef.current?.userTakeover() ?? false;
      if (!hadLinkLock) lockFreeze.release();
      void postAction(ROUTE_PATH + '/lock/release?pet=' + encodeURIComponent(cfg.id), { force: true });
    };

    // 共享运行时：状态容器、驱动与跨关注点动作拼成一份，指令处理按需取值。
    const hub: CardHub = {
      anims: () => cfgRef.current.animations,
      applyThrow: motion.applyThrow,
      bubbles,
      card,
      cfg: () => cfgRef.current,
      isDragging: () => drag.isActive(),
      ownAnim,
      // 第四个参数 = 宿主指令：来自 pets.<id>.anim 的点播，不按「用户点击」判睡觉
      playByName: (anim, playbackId, keepFacing) => {
        // ⚠️ 先打标再换源：锁的语义是"只准 WE 的动画进来，其它一律拒绝"，
        // 动画链靠这个标记区分我方段与碎碎念/随机链，不会误拦。（一次性标记）
        ownAnim.markNextExternal();
        menuActions.run({ anim, label: anim }, playbackId, keepFacing, true);
      },
      posFollow: motion.posFollow,
      speak: (text, image, url, duration, anim) => liveRef.current.flow?.speak(text, image, url, duration, anim),
      // 睡觉是状态不是指令：自动来源（工作状态/余额/碎碎念）读它决定要不要闭嘴
      sleeping: () => liveRef.current.flow?.sleeping() ?? false,
      // 占用锁：锁的语义是把控制权交给第三方，睡觉的菜单闸门与自动化闸门都对持锁者让路
      locked: () => ownAnim.isFrozen(),
      stopMotion: motion.stopMove,
      tryWalk: motion.walk.tryMove,
    };
    // 七条指令的分派在 cue-effects：这里只把当拍 props 交过去。
    useCueEffects(hub, props);
    // 动画流比指令处理晚一步创建：它要读工作状态，也要经 hub 说话与恢复档位。
    const flow = useAnimationFlow(hub, workStatus);
    liveRef.current.flow = flow;

    // 联动控制面解锁 / 用户接管后的收尾：优先补「持锁期间暂存的睡觉叶子」，否则回工作档位或 idle。
    // 与 lockFreeze 的 onResumed 同口径；额外的分支是 page 锁期间被延后的睡觉。
    const resumeAfterExternalControl = (): void => {
      const deferred = deferredSleepRef.current;
      if (deferred !== null && deferred.sleeping) {
        deferredSleepRef.current = null;
        liveRef.current.flow?.applySleep(deferred);
        return;
      }
      deferredSleepRef.current = null;
      if (liveRef.current.flow?.resumeWorkStatusAnim() ?? false) return;
      const idle = cfgRef.current.animations.idle;
      if (idle.length) {
        card.actions.setAnim(pick(idle, card.animRef.current));
        card.actions.setOnce(true);
        card.actions.bumpSeq();
      }
    };

    // 联动控制面：把旧版 14 项私有能力做成正式服务 petApiDshwe.link。
    // 每只宠物一份控制器，挂载时登记进页面注册表、卸载即摘除；冻结/运动/气泡/播放全部实时取值，不挂 window 全局。
    useEffect(() => {
      // `commitRatio` 的目的是"记住位置"（下次重渲染/持久化用），不是驱动位移——
      // 位移由下方的 `placeAt` 每帧直接写 DOM。早先它每帧 `setCustomPos`（React state），
      // 等于每帧一次重渲染：外部逐帧定位时既卡顿、又与 placeAt 抢着写造成抽搐。
      // 这里做**去抖**：250ms 内的连续位置合并成一次提交，并保留最后一次的值；卸载时清理定时器。
      let pendingRatio: { rx: number; ry: number } | null = null;
      let ratioTimer: ReturnType<typeof setTimeout> | null = null;
      const flushRatio = () => {
        ratioTimer = null;
        const value = pendingRatio;
        pendingRatio = null;
        if (value) actions.setCustomPos(value);
      };
      const controller = createLinkControl({
        petId: cfg.id,
        // 实际生效的显示端由配置 display 解析（both → web，desktop → desktop）。
        display: () => cfgRef.current.display,
        halfSize: () => {
          const m = derivePetMetrics(cfgRef.current.size);
          return { w: m.halfW, h: m.halfH };
        },
        viewport: () => ({ width: window.innerWidth, height: window.innerHeight }),
        root: () => rootRef.current,
        placeAt: (left, top) => {
          const el = rootRef.current;
          if (el === null) return;
          el.style.left = left + 'px';
          el.style.top = top + 'px';
          el.style.right = 'auto';
          el.style.bottom = 'auto';
          el.style.transform = 'translate(0px,0px)';
        },
        commitRatio: (ratio: { rx: number; ry: number }) => {
          pendingRatio = ratio;
          if (ratioTimer === null) ratioTimer = setTimeout(flushRatio, 250);
        },
        ratioOf: () => card.customPosRef.current,
        stopAutonomy: () => motion.stopMove(),
        stopDragFollow: () => drag.stopFollow(),
        startThrow: (left, top, vx, vy) => motion.startThrow(left, top, vx, vy),
        stopFlight: () => motion.flight.stop(),
        isFlying: () => motion.flight.isFlying(),
        box: () => motion.box(),
        velocity: () => motion.flight.velocity(),
        freeze: () => {
          liveRef.current.ownAnim.setFrozen(true);
          motion.stopMove();
        },
        thaw: (resume) => {
          liveRef.current.ownAnim.setFrozen(false);
          if (resume) {
            resumeAfterExternalControl();
            return;
          }
          // 睡觉时保持睡姿：不注入 idle，但要恢复被冻结暂停的那段视频。
          const el = liveRef.current.ownAnim.frontVideo();
          if (el !== null) void el.play().catch(() => {});
        },
        isSleeping: () => liveRef.current.flow?.sleeping() ?? false,
        hideAllBubbles: () => bubbles.hideAll(),
        applyBubbleDuration: (ms) => {
          setBubbleDurationMs(ms);
        },
        frontVideo: () => liveRef.current.ownAnim.frontVideo(),
        playingPlayback: () => liveRef.current.ownAnim.playingPlayback(),
        currentAnim: () => card.animRef.current,
        kickState: () => requestStateKick(),
      });
      linkControlRef.current = controller;
      const off = registerLink(cfg.id, controller);
      return () => {
        if (ratioTimer !== null) {
          clearTimeout(ratioTimer);
          ratioTimer = null;
        }
        pendingRatio = null;
        off();
        controller.dispose();
        if (linkControlRef.current === controller) linkControlRef.current = null;
      };
      // 只按宠物 id 挂载/卸载一次；其余能力都经 ref 实时取值。
      // eslint-disable-next-line react-hooks/exhaustive-deps -- 驱动与 setter 是稳定引用，变化原因只有 cfg.id
    }, [cfg.id]);

    // 睡觉：宿主写叶子、渲染端执行；只在叶子变化时推一次（未变化的重渲染不重播动画）。
    // 第三方接管（页面内 link 租约）优先于睡：持锁期间到来的睡觉叶子先暂存，解锁后由 resumeAfterExternalControl 补。
    useEffect(() => {
      if (!sleep) return;
      if (linkControlRef.current?.isLocked()) {
        deferredSleepRef.current = sleep;
        return;
      }
      deferredSleepRef.current = null;
      flow.applySleep(sleep);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- 只按叶子变化次数触发，sleep 是当拍快照
    }, [sleepTick]);

    const stageStyle = petStageStyle(dragging, bottomPad);
    const rootStyle = petRootStyle(
      customPos,
      { width: window.innerWidth, height: window.innerHeight },
      { h: halfH, w: halfW },
    );

    return {
      // 气泡单槽：四种气泡共用同一套定位，按优先级只挂一个。
      bubble: bubbles.node(),
      corner,
      facing,
      fontBubblePx: fontPx.bubble,
      fontTipPx: fontPx.tip,
      marginX: margin.x,
      marginY: margin.y,
      name: cfg.name,
      onClick: () => {
        // 拖拽守卫必须在睡觉分支之前：指针捕获后浏览器一定会在松手时补发一次 click，
        // 它不是点击（拖了多久都一样）。醒着时这条由 drag.onClick 内部判，睡觉分支绕过了那里。
        if (drag.justDragged() || drag.isActive()) return;
        const phase = liveRef.current.flow?.sleepPhase() ?? null;
        // 真睡着（循环中或醒来过渡）：点一下 = 叫醒。挤压与音效照常，
        // 但不播点击回应动画——这一下的产物是「起来」。
        if (phase !== null && phase !== 'start') {
          const front = ownAnim.frontVideo();
          if (front) liveRef.current.squash.start(front);
          playClickSound();
          void postAction(ROUTE_PATH + '/wake?pet=' + encodeURIComponent(cfg.id));
          return;
        }
        // 入睡过渡里被点：这次入睡作废，按普通点击处理（挤压 + 音效 + 点击回应），不再播「起来」
        if (phase === 'start') void postAction(ROUTE_PATH + '/wake?pet=' + encodeURIComponent(cfg.id));
        drag.onClick();
      },
      onContextMenu: entry.handleContextMenu,
      onPointerDown: drag.onPointerDown,
      onPointerEnter: entry.onPointerEnter,
      onPointerLeave: entry.onPointerLeave,
      onPointerMove: drag.onPointerMove,
      onPointerUp: drag.onPointerUp,
      rootRef,
      rootStyle,
      size,
      stageRef,
      stageStyle,
      tipOn,
      tipRef,
      videoARef,
      videoBRef,
    };
  };
}
