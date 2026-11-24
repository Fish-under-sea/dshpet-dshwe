/**
 * /state 轮询唤醒（src/client/pet/state-poll.ts + src/client/state-kick.ts）的集成单测。
 *
 * 契约：`link.pollState()` 经 state-kick 唤醒时，必须**中止在挂的长轮询并立即重发**，
 * 而不是新增一条播放/状态通道，也不是静默吞掉。这里用假 fetch + AbortSignal 断言这一条。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { runStatePoll } from './state-poll.ts';
import { requestStateKick, resetStateKick } from '../state-kick.ts';
import type { PollState } from '../../shared/state.ts';

/** 等一个宏任务，让轮询循环推进。 */
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** 轮询直到 predicate 成立或超时。 */
async function waitUntil(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待超时');
    await tick();
  }
}

/** 一个带 counter 的最小快照。 */
function snapshot(counter: number): PollState {
  return { counter, sections: {}, pets: {} };
}

describe('runStatePoll —— pollState 唤醒现有轮询', () => {
  test('唤醒会中止在挂的长轮询并立即重发（不绕过协议）', async () => {
    resetStateKick();
    let calls = 0;
    let aborted = 0;
    const signals: (AbortSignal | undefined)[] = [];
    let alive = true;
    let dispatched = 0;

    const fetchMock = (options?: {
      since: number;
      timeoutMs: number;
      signal?: AbortSignal;
    }): Promise<PollState | null> => {
      calls++;
      signals.push(options?.signal);
      if (calls === 1) return Promise.resolve(snapshot(1)); // 首拍普通请求，探出支持长轮询
      // 之后都是长轮询：挂起，直到被 pollState 唤醒中止。
      return new Promise<PollState | null>((resolve) => {
        const signal = options?.signal;
        signal?.addEventListener(
          'abort',
          () => {
            aborted++;
            resolve(null);
          },
          { once: true },
        );
      });
    };

    const run = runStatePoll({
      fetch: fetchMock,
      onState: () => {
        dispatched++;
      },
      waitMs: 1000,
      fallbackMs: 1000,
      isAlive: () => alive,
    });

    // 首拍普通请求分发，然后进入第一次长轮询挂起。
    await waitUntil(() => calls >= 2);
    assert.equal(dispatched, 1, '首拍应分发一次');
    assert.equal(aborted, 0, '还没唤醒，长轮询应挂着');
    assert.equal(signals.at(-1)?.aborted, false);

    // 唤醒：应在挂的长轮询被中止，循环立即重发。
    assert.equal(requestStateKick(), true, '轮询已登记唤醒器');
    await waitUntil(() => calls >= 3);
    assert.equal(aborted, 1, '唤醒应中止在挂长轮询');
    assert.equal(signals[1]?.aborted, true, '第二次请求的信号被中止');

    // 收尾：停活并再唤一次，让第三次挂起的请求中止，循环退出。
    alive = false;
    requestStateKick();
    await run;
    await tick();
    assert.equal(requestStateKick(), false, '循环退出后唤醒器已注销');
  });

  test('未挂载即退出：不残留唤醒器', async () => {
    resetStateKick();
    let calls = 0;
    await runStatePoll({
      fetch: () => {
        calls++;
        return Promise.resolve(null);
      },
      onState: () => {},
      waitMs: 1000,
      fallbackMs: 1000,
      isAlive: () => false,
    });
    assert.equal(calls, 0);
    assert.equal(requestStateKick(), false);
  });
});
