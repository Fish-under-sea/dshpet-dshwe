/**
 * /state 轮询唤醒通道（src/client/state-kick.ts）的单测。
 *
 * 契约：没装轮询时唤醒返回 false（不假装成功）；装了之后每次唤醒调用一次；注销后失效。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { installStateKicker, requestStateKick, resetStateKick } from './state-kick.ts';

describe('state-kick —— 唤醒现有轮询', () => {
  test('没登记时返回 false', () => {
    resetStateKick();
    assert.equal(requestStateKick(), false);
  });

  test('登记后每次唤醒调用一次，且返回 true', () => {
    resetStateKick();
    let n = 0;
    installStateKicker(() => {
      n++;
    });
    assert.equal(requestStateKick(), true);
    assert.equal(requestStateKick(), true);
    assert.equal(n, 2);
  });

  test('注销后不再唤醒', () => {
    resetStateKick();
    let n = 0;
    installStateKicker(() => {
      n++;
    });
    installStateKicker(null);
    assert.equal(requestStateKick(), false);
    assert.equal(n, 0);
  });
});
