/**
 * 气泡时长可变值（src/client/pet/timings.ts）的单测。
 *
 * 契约：默认是 10s；setBubbleDurationMs 只接受有限正数；reset 回默认。
 * 联动控制面 `link.setBubbleDuration` 最终落在这里，所以这里的口径必须稳。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { BUBBLE_DURATION_MS, bubbleDurationMs, resetBubbleDuration, setBubbleDurationMs } from './timings.ts';

describe('bubbleDurationMs —— 可变气泡时长', () => {
  test('默认等于 BUBBLE_DURATION_MS', () => {
    resetBubbleDuration();
    assert.equal(bubbleDurationMs(), BUBBLE_DURATION_MS);
  });

  test('设置有限正数生效；非法值不动当前值', () => {
    resetBubbleDuration();
    assert.equal(setBubbleDurationMs(3000), true);
    assert.equal(bubbleDurationMs(), 3000);
    assert.equal(setBubbleDurationMs(0), false);
    assert.equal(setBubbleDurationMs(-1), false);
    assert.equal(setBubbleDurationMs(Number.NaN), false);
    assert.equal(setBubbleDurationMs(Number.POSITIVE_INFINITY), false);
    assert.equal(bubbleDurationMs(), 3000, '非法值不改动');
  });

  test('reset 回默认', () => {
    setBubbleDurationMs(1234);
    resetBubbleDuration();
    assert.equal(bubbleDurationMs(), BUBBLE_DURATION_MS);
  });
});
