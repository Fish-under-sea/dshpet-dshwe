/**
 * 斜杠命令冲突降级回归测试：
 * 与官方 dsh-pet 共存时，主命令名（/balance /pet /chat）可能已被占用，
 * 此时不得让宿主 apply 崩溃，必须自动降级到带 -dshwe 后缀的别名。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { registerBalanceCommand } from './command-balance.ts';
import { registerPetCommand } from './command-pet.ts';
import { registerChatCommand } from './command-chat.ts';

interface RegisteredCmd {
  name: string;
  description: string;
  handler: (arg: { rawInput: string }) => unknown;
}

/** 模拟 DSH @deepseek-ai/dsh-commands：同名全局注册时抛出与真实宿主一致的错误。 */
function createMockCommandHost(preRegistered: readonly string[] = []) {
  const registered = new Map<string, RegisteredCmd>();
  for (const name of preRegistered) {
    registered.set(name, { name, description: 'pre-existing', handler: () => ({ kind: 'success' }) });
  }
  const disposers: Array<() => void> = [];
  const warnings: string[] = [];

  const ctx = {
    logger: {
      warn: (msg: string) => warnings.push(msg),
    },
    commands: {
      register(def: RegisteredCmd) {
        if (registered.has(def.name)) {
          throw new Error(
            `command "${def.name}" is already registered (for a per-agent variant, mount a command-injected plugin under that agent's \`agent.ctx\`)`,
          );
        }
        registered.set(def.name, def);
        return () => {
          if (registered.get(def.name) === def) registered.delete(def.name);
        };
      },
    },
    effect(setup: () => (() => void) | void) {
      const dispose = setup();
      if (typeof dispose === 'function') disposers.push(dispose);
    },
  };

  return {
    ctx,
    registered,
    warnings,
    disposeAll: () => {
      for (const off of disposers.splice(0)) off();
    },
  };
}

describe('斜杠命令注册 —— 独立运行与官方 dsh-pet 共存', () => {
  test('无冲突时正常注册 /balance、/pet、/chat', () => {
    const host = createMockCommandHost();
    registerBalanceCommand({
      ctx: host.ctx,
      effectivePetList: () => [],
      refreshBalance: async () => {},
      sleep: { sleeping: () => false } as never,
      sleepRefusalText: () => '在睡',
    });
    registerPetCommand({
      ctx: host.ctx,
      effectivePetList: () => [],
      petDisplayName: (p) => String(p.id),
      resolveActivePetId: () => '',
      setActivePetId: () => {},
    });
    registerChatCommand({
      ctx: host.ctx,
      chatWithPet: async () => ({ ok: true, text: 'hi' }),
      log: { warn: (m: string) => host.warnings.push(m) } as never,
      publishWhisper: async () => ({ ok: true, text: 'hi' }),
      resolveActivePetId: () => '',
      sleep: { sleeping: () => false } as never,
      sleepRefusalText: () => '在睡',
    });

    assert.equal(host.registered.has('balance'), true);
    assert.equal(host.registered.has('pet'), true);
    assert.equal(host.registered.has('chat'), true);
    assert.equal(host.warnings.length, 0);

    host.disposeAll();
    assert.equal(host.registered.size, 0);
  });

  test('与官方 dsh-pet 共存（主命令已被占用）→ 不崩溃，自动降级到 -dshwe 别名', () => {
    const host = createMockCommandHost(['balance', 'pet', 'chat']);
    const log = { warn: (m: string) => host.warnings.push(m) } as never;

    assert.doesNotThrow(() => {
      registerBalanceCommand({
        ctx: host.ctx,
        effectivePetList: () => [],
        refreshBalance: async () => {},
        sleep: { sleeping: () => false } as never,
        sleepRefusalText: () => '在睡',
        log,
      });
      registerPetCommand({
        ctx: host.ctx,
        effectivePetList: () => [],
        petDisplayName: (p) => String(p.id),
        resolveActivePetId: () => '',
        setActivePetId: () => {},
        log,
      });
      registerChatCommand({
        ctx: host.ctx,
        chatWithPet: async () => ({ ok: true, text: 'hi' }),
        log,
        publishWhisper: async () => ({ ok: true, text: 'hi' }),
        resolveActivePetId: () => '',
        sleep: { sleeping: () => false } as never,
        sleepRefusalText: () => '在睡',
      });
    });

    assert.equal(host.registered.has('balance-dshwe'), true, 'balance 冲突后应降级注册 balance-dshwe');
    assert.equal(host.registered.has('pet-dshwe'), true, 'pet 冲突后应降级注册 pet-dshwe');
    assert.equal(host.registered.has('chat-dshwe'), true, 'chat 冲突后应降级注册 chat-dshwe');
    assert.equal(host.warnings.length, 3);

    host.disposeAll();
    // 卸载只清理自己注册的别名，不得误删原版 dsh-pet 的命令。
    assert.equal(host.registered.has('balance-dshwe'), false);
    assert.equal(host.registered.has('balance'), true);
  });

  test('主命令与别名都被占用 → 告警但不抛出，返回安全空清理函数', () => {
    const host = createMockCommandHost(['balance', 'balance-dshwe']);
    const log = { warn: (m: string) => host.warnings.push(m) } as never;

    assert.doesNotThrow(() => {
      registerBalanceCommand({
        ctx: host.ctx,
        effectivePetList: () => [],
        refreshBalance: async () => {},
        sleep: { sleeping: () => false } as never,
        sleepRefusalText: () => '在睡',
        log,
      });
    });
    assert.ok(host.warnings.length >= 1);
    assert.doesNotThrow(() => host.disposeAll());
  });
});
