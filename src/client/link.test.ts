/**
 * 联动控制面注册表与门面（src/client/link.ts）的单测。
 *
 * 覆盖契约：
 *  - 登记/摘除只动自己那一份；主实例（无参兜底）随登记变化；
 *  - 门面每项按 petId 路由到对应控制器，未登记时给安全空值（null / false）；
 *  - 版本与目标随主实例透出；
 *  - 无 window 全局残留：源码里不得再出现旧私有门面的任何 `__dsh*` 全局名（grep 判据）。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { createLinkFacade, linkController, linkTargets, registerLink, resetLink } from './link.ts';
import type { PetLinkController } from './pet/card/link-control.ts';

/** 造一个只记录/回话的假控制器，用于验证门面路由。 */
function fakeController(petId: string, version = 7): PetLinkController {
  const snapshot = { playbackId: petId, anim: 'a', currentTime: 0, duration: 0, paused: true, buffering: false };
  return {
    version,
    target: petId,
    surface: 'web',
    allowedAnim: () => null,
    getRoot: () => null,
    adoptPosition: () => true,
    pollState: () => true,
    getPlayback: () => snapshot,
    throwNative: () => 1,
    stopNativeThrow: () => true,
    getNativeThrow: (id) => ({ id, active: false, cancelled: false, state: null }),
    allowBubble: () => true,
    hideBubble: () => true,
    setBubbleDuration: () => true,
    lock: () => true,
    unlock: () => true,
    isLocked: () => false,
    canBubble: () => false,
    userTakeover: () => false,
    dispose: () => {},
  };
}

describe('link 注册表 —— 登记 / 摘除 / 主实例', () => {
  test('登记后按 id 取到；摘除后取不到', () => {
    resetLink();
    const off = registerLink('a', fakeController('a'));
    assert.equal(linkController('a')?.target, 'a');
    assert.deepEqual(linkTargets(), ['a']);
    off();
    assert.equal(linkController('a'), null);
    assert.deepEqual(linkTargets(), []);
  });

  test('主实例：无参取第一个登记的那只，摘除后顺延到下一只', () => {
    resetLink();
    const offA = registerLink('a', fakeController('a'));
    registerLink('b', fakeController('b'));
    assert.equal(linkController()?.target, 'a', '无参取主实例');
    offA();
    assert.equal(linkController()?.target, 'b', '主实例摘除后顺延');
  });

  test('同一 id 重挂载：旧清理函数不误摘新控制器', () => {
    resetLink();
    const off1 = registerLink('x', fakeController('x', 1));
    registerLink('x', fakeController('x', 2));
    off1(); // 旧实例晚于新实例卸载
    assert.equal(linkController('x')?.version, 2, '新控制器必须还在');
  });

  test('清理函数重复调用无害', () => {
    resetLink();
    const off = registerLink('a', fakeController('a'));
    off();
    off();
    assert.deepEqual(linkTargets(), []);
  });
});

describe('link 门面 —— 按 petId 路由，未登记给安全空值', () => {
  test('显式 petId 路由到对应控制器', () => {
    resetLink();
    registerLink('a', fakeController('a'));
    registerLink('b', fakeController('b'));
    const link = createLinkFacade();
    assert.equal(link.getPlayback('b')?.playbackId, 'b');
    assert.equal(link.getPlayback('a')?.playbackId, 'a');
    // 无参走主实例
    assert.equal(link.getPlayback()?.playbackId, 'a');
  });

  test('未登记：读方法给 null，写方法给 false', () => {
    resetLink();
    const link = createLinkFacade();
    assert.equal(link.getRoot(), null);
    assert.equal(link.getPlayback(), null);
    assert.equal(link.getNativeThrow(1), null);
    assert.equal(link.adoptPosition({ x: 1, y: 2 }), false);
    assert.equal(link.pollState(), false);
    assert.equal(link.throwNative({ x: 1, y: 2 }, { vx: 1, vy: 1 }), false);
    assert.equal(link.stopNativeThrow(1), false);
    assert.equal(link.allowBubble(), false);
    assert.equal(link.hideBubble(), false);
    assert.equal(link.setBubbleDuration(1000), false);
    assert.equal(link.lock('x'), false);
    assert.equal(link.unlock(), false);
    assert.equal(link.isLocked(), false);
  });

  test('version / target 随主实例透出；没有控制器时 0 / null', () => {
    resetLink();
    const link = createLinkFacade();
    assert.equal(link.version, 0);
    assert.equal(link.target, null);
    registerLink('a', fakeController('a', 9));
    assert.equal(link.version, 9);
    assert.equal(link.target, 'a');
  });

  test('lock 必须透传第 5 参数 allowAnim，且 allowedAnim 可读当前白名单', () => {
    resetLink();
    const received: unknown[][] = [];
    let currentAllowed: string | null = null;
    const ctrl = fakeController('petA');
    ctrl.lock = (...args: unknown[]) => {
      received.push(args);
      currentAllowed = typeof args[4] === 'string' && args[4] !== '' ? args[4] : null;
      return true;
    };
    ctrl.allowedAnim = () => currentAllowed;
    registerLink('petA', ctrl);

    const link = createLinkFacade();
    assert.equal(link.lock('pet-link', 10_000, true, 'petA', '通用-右侧螃蟹步-dshwe'), true);
    assert.deepEqual(received, [['pet-link', 10_000, true, 'petA', '通用-右侧螃蟹步-dshwe']]);
    assert.equal(link.allowedAnim('petA'), '通用-右侧螃蟹步-dshwe');
    assert.equal(link.allowedAnim('nonexistent'), null);
  });
});

/** 递归收集某目录下的非测试 ts 文件。 */
function collectSources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      collectSources(full, out);
    } else if (name.endsWith('.ts') && !name.endsWith('.test.ts')) {
      out.push(full);
    }
  }
  return out;
}

describe('无 window 全局残留（grep 判据）', () => {
  // 旧私有门面用过的 window 全局名：一个都不许再出现（注释里也不留，避免 grep 误判为残留）。
  // 用拼接构造，避免本测试文件自身把「连续旧名」写进源码而污染 grep 判据。
  const forbidden = [
    '__dsh' + 'WePetCtl',
    '__dsh' + 'PetCtl',
    '__dsh' + 'PetLock',
    '__dsh' + 'PetBubbleLock',
    '__dsh' + 'PetCtrls',
  ];
  const clientSrc = join(process.cwd(), 'src', 'client');

  test('browser 半侧源码不含任何旧控制面 window 全局名', () => {
    const hits: string[] = [];
    for (const file of collectSources(clientSrc)) {
      const text = readFileSync(file, 'utf8');
      for (const token of forbidden) {
        if (text.includes(token)) hits.push(file + ' -> ' + token);
      }
    }
    assert.deepEqual(hits, [], '残留：\n' + hits.join('\n'));
  });

  test('app.ts 通过 ctx.provide 暴露 link 分组（createLinkFacade）', () => {
    const app = readFileSync(join(clientSrc, 'app.ts'), 'utf8');
    assert.ok(app.includes('createLinkFacade()'), '装配层必须 provide link 门面');
    assert.ok(app.includes('link:'), 'provide 对象里要有 link 字段');
  });
});
