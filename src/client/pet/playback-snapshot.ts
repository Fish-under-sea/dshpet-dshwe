/**
 * 从 `<video>` 元素读一份播放进度快照：浏览器半侧两处共用同一口径。
 *
 * 一处是注册给只读服务 `petApiDshwe.progress` 的读法（`src/client/progress.ts`），
 * 一处是联动控制面 `petApiDshwe.link.getPlayback()`（`src/client/pet/card/link-control.ts`）。
 * 两边必须给出相同的字段语义，否则第三方在两个入口读到不同的时间读数。
 *
 * 纯函数：只读元素属性，不缓存、不订阅，读到的就是这一刻的值。
 * @module dsh-pet-dshwe/src/client/pet/playback-snapshot
 */

/** 一次播放进度快照，字段全部取自前台 `<video>`。 */
export interface PlaybackSnapshot {
  /** 本次播放的编号；`null` = 自播动画（随机走位 / 点击 / 碎碎念 / 余额…），不是第三方点播。 */
  playbackId: string | null;
  /** 当前动画名：动作名或 `url` 点播地址；用 `playbackId` 是否非空分辨第三方点播。 */
  anim: string;
  /** 当前播放位置，秒。 */
  currentTime: number;
  /** 视频总长，秒；元数据未就绪时为 `0`。 */
  duration: number;
  /** 是否暂停；播放到结尾也是 `true`。 */
  paused: boolean;
  /** 是否缓冲：`readyState < 3`（HAVE_FUTURE_DATA）或正在 seek。 */
  buffering: boolean;
}

/**
 * 读一份进度快照。
 *
 * @param element - 前台 `<video>`；`null` = 首帧还没挂上，返回可解析的零值而不是 `undefined`。
 * @param playbackId - 正在播的点播编号；自播为 `null`。
 * @param anim - 当前动画名或地址。
 * @returns 进度快照；`duration` 在元数据就绪前统一成 `0`。
 */
export function readPlaybackSnapshot(
  element: HTMLVideoElement | null,
  playbackId: string | null,
  anim: string,
): PlaybackSnapshot {
  if (element === null) {
    return { playbackId, anim, currentTime: 0, duration: 0, paused: true, buffering: false };
  }
  // duration 在元数据就绪前是 NaN，统一成 0。
  const duration = Number.isFinite(element.duration) && element.duration > 0 ? element.duration : 0;
  return {
    playbackId,
    anim,
    currentTime: element.currentTime,
    duration,
    paused: element.paused,
    buffering: element.readyState < 3 || element.seeking,
  };
}
