/**
 * 插件身份与共存隔离契约测试（Issues #1 / #3 / #4）：
 *  - package.json#name、cordis.patch.yml、host 入口、client 入口注册 id 必须一致，防止 web boot 重复注册崩溃；
 *  - 客户端插槽 / 字典命名空间 / 侧栏标签 / 快捷键 id 必须与官方 dsh-pet 隔离，避免共存冲突；
 *  - 所有语言包的卸载命令必须指向真实包名 dshpet-dshwe。
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { name as hostName } from '../host/index.ts';
import { makeFactory } from './app.ts';
import { dicts, NS } from './settings/locales/index.ts';
import { PET_CHAT_COMMAND_ID } from './chat/shortcut.ts';

const ROOT = process.cwd();
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
  name: string;
  version: string;
  _upstream?: { tgzName?: string };
};

describe('插件身份一致性（防 web boot 崩溃）', () => {
  test('package.json#name、host 导出名、cordis.patch.yml 与 client 入口注册 id 完全一致', () => {
    assert.equal(pkg.name, 'dshpet-dshwe');
    assert.equal(hostName, pkg.name, 'host export const name 必须等于 package.json#name');

    const patch = readFileSync(join(ROOT, 'cordis.patch.yml'), 'utf8');
    // 商城预检要求 id 行尾不得带注释
    assert.match(
      patch,
      new RegExp(`^\\s*-\\s*id:\\s*${pkg.name}\\r?$`, 'm'),
      'cordis.patch.yml id 必须等于包名且行尾无注释',
    );
    assert.match(patch, new RegExp(`name:\\s*'${pkg.name}'`), 'cordis.patch.yml name 必须等于包名');

    const clientEntry = readFileSync(join(ROOT, 'src', 'client', 'index.ts'), 'utf8');
    assert.ok(!clientEntry.includes("id: 'dsh-pet-dshwe'"), 'src/client/index.ts 不得再硬编码旧注册 id');
    assert.ok(clientEntry.includes(pkg.name), 'src/client/index.ts 应使用真实包名或构建注入值');
  });

  test('_upstream.tgzName 与真实包名对齐', () => {
    assert.ok(pkg._upstream?.tgzName?.startsWith(`${pkg.name}-`), `tgzName 应以 ${pkg.name}- 开头`);
  });

  test('全部语言包的卸载命令指向真实包名 dshpet-dshwe', () => {
    for (const [lang, dict] of Object.entries(dicts)) {
      assert.ok(
        dict.uninstallCmd.includes(`remove ${pkg.name}`),
        `${lang} 语言包的 uninstallCmd 应为 remove ${pkg.name}，实际：${dict.uninstallCmd}`,
      );
    }
  });
});

describe('与官方 dsh-pet 共存隔离（客户端插槽 / 命名空间 / 快捷键 / 命令装饰）', () => {
  test('客户端插件导出名、插槽 id、locale 命名空间与侧栏快捷键均已与原版隔离', () => {
    assert.equal(NS, 'dshpet-dshwe.config', 'locale 命名空间不应与原版 pet.config 冲突');
    assert.equal(PET_CHAT_COMMAND_ID, 'dshpet-dshwe-chat.open', '快捷键 id 不应与原版 pet-chat.open 冲突');

    const factory = makeFactory();
    const fakeReact = {
      useEffect: () => {},
      useRef: <T>(x: T) => ({ current: x }),
      useState: <T>(x: T) => [x, () => {}],
      useCallback: <T>(fn: T) => fn,
    };
    const mod = factory((m: string) => {
      if (m === 'react') return fakeReact;
      if (m === 'react/jsx-runtime') return { jsx: () => null };
      throw new Error('optional missing: ' + m);
    }) as { name: string; apply: (ctx: unknown) => void };

    assert.equal(mod.name, pkg.name, 'client module.exports.name 必须等于 package.json#name');

    const registeredSlots: Array<{ name: string; id?: string; key?: string }> = [];
    const decoratedCommands: string[] = [];
    const providedServices: string[] = [];
    const registeredLocales: string[] = [];

    const ctx = {
      locale: {
        register: (ns: string) => {
          registeredLocales.push(ns);
          return () => {};
        },
        bind: () => (k: string) => k,
      },
      provide: (serviceName: string) => {
        providedServices.push(serviceName);
      },
      effect: (fn: () => (() => void) | void) => {
        fn();
      },
      get: (serviceName: string) => {
        if (serviceName === 'commandUi') {
          return {
            decorate: (def: { name: string }) => {
              // 模拟原版 dsh-pet 已装饰 /pet 时抛出重复异常：不得拖垮 apply！
              if (def.name === 'pet') throw new Error('commandUi: "pet" is already decorated');
              decoratedCommands.push(def.name);
              return () => {};
            },
          };
        }
        return undefined;
      },
      slots: {
        inject: (_name: string, gen: () => Generator<unknown, void, unknown>) => {
          Array.from(gen());
        },
        register: (opts: { name: string; id?: string; key?: string }) => {
          registeredSlots.push(opts);
          return () => {};
        },
      },
    };

    assert.doesNotThrow(() => mod.apply(ctx));
    assert.deepEqual(registeredLocales, ['dshpet-dshwe.config']);
    assert.deepEqual(providedServices, ['petApiDshwe']);
    assert.ok(
      registeredSlots.some((s) => s.name === 'shell.overlay' && s.id === 'dshpet-dshwe'),
      'shell.overlay 插槽 id 必须隔离为 dshpet-dshwe',
    );
    assert.ok(
      registeredSlots.some((s) => s.name === 'settings.section' && s.id === 'dshpet-dshwe-config'),
      'settings.section 插槽 id 必须隔离为 dshpet-dshwe-config',
    );
    assert.ok(
      decoratedCommands.includes('pet-dshwe'),
      '原版 /pet 装饰冲突时不崩溃，且降级命令 /pet-dshwe 仍注册弹出选择框',
    );
  });
});
