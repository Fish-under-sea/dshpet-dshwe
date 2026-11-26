/**
 * 站点入口解析的单元测试（旧版连接服务、新版入口事件、安全过滤与无入口兜底）。
 *
 * 钉住的不变式：
 *   - 旧方法存在时必须原样调用，且接收者仍是 `connection`（改写成解构调用就会失配）；
 *   - 新事件必须以 `webServer` 为 subject 同步分发（缺失时传 `null`，避免触发 Cordis `_resolve` 错位）；
 *   - 只采纳同源且 `open: true` 的入口，并优先命中同路径单一非空 `?token=` 条目；
 *   - 拒绝跨源、非法 URL、`open: false` 展示用入口；`connection` / `emit` 缺失或抛错时不崩溃。
 *
 * 跑法：node --experimental-strip-types --test src/host/plugin/desktop/site-url.test.ts
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { resolveDesktopSiteUrl, resolveWebServerOrigin, tryResolveDesktopSiteUrl } from './site-url.ts';

const ORIGIN = 'http://127.0.0.1:8123';

describe('resolveDesktopSiteUrl —— 站点入口解析', () => {
  test('旧版连接方法：接收者不变，直接用原入口', () => {
    const connection = {
      authenticatedUrl(origin: string) {
        assert.equal(this, connection);
        assert.equal(origin, ORIGIN);
        return `${origin}/?token=test-only`;
      },
    };
    assert.equal(resolveDesktopSiteUrl({ connection }, ORIGIN), `${ORIGIN}/?token=test-only`);
  });

  test('独立模式：沿用设置页入口', () => {
    const ctx = { connection: { authenticatedUrl: () => `${ORIGIN}/standalone-ai/#token=test-only` } };
    assert.equal(resolveDesktopSiteUrl(ctx, ORIGIN), `${ORIGIN}/standalone-ai/#token=test-only`);
  });

  test('严格 Cordis 上下文：通过 ctx.get(name, false) 读取服务而不触发严格 getter', () => {
    const connection = {
      authenticatedUrl(origin: string) {
        assert.equal(this, connection);
        return `${origin}/?token=via-get`;
      },
    };
    const ctx = {
      get(name: string, required?: boolean) {
        assert.equal(required, false);
        return name === 'connection' ? connection : undefined;
      },
      get connection(): never {
        throw new Error('strict getter should not be accessed when get() exists');
      },
    };
    assert.equal(resolveDesktopSiteUrl(ctx, ORIGIN), `${ORIGIN}/?token=via-get`);
  });

  test('新版事件：以 webServer 为 subject 同步收集入口', () => {
    const webServer = {};
    const ctx = {
      connection: {},
      webServer,
      emit(scope: unknown, event: string, origin: string, entries: { url: string; open: boolean }[]) {
        assert.equal(this, ctx);
        assert.equal(scope, webServer);
        assert.equal(event, 'webserver/entry-url');
        assert.equal(origin, ORIGIN);
        entries.push({ url: `${origin}/?token=test-only`, open: true });
      },
    };
    assert.equal(resolveDesktopSiteUrl(ctx, ORIGIN), `${ORIGIN}/?token=test-only`);
  });

  test('入口顺序：优先命中单一非空 token 的 open 入口，跳过 open:false 与非 token 入口', () => {
    const ctx = {
      connection: {},
      emit(_scope: unknown, _event: string, origin: string, entries: { url: string; open: boolean }[]) {
        entries.push(
          { url: `${origin}/hidden?token=hidden`, open: false },
          { url: `${origin}/docs`, open: true },
          { url: `${origin}/?token=`, open: true },
          { url: `${origin}/?token=a&token=b`, open: true },
          { url: `${origin}/?token=first`, open: true },
          { url: `${origin}/?token=second`, open: true },
        );
      },
    };
    assert.equal(resolveDesktopSiteUrl(ctx, ORIGIN), `${ORIGIN}/?token=first`);
  });

  test('安全边界：拒绝跨源入口，非 token 的同源 open 入口作为次优保留', () => {
    const foreignOnlyCtx = {
      connection: {},
      emit(_scope: unknown, _event: string, _origin: string, entries: { url: string; open: boolean }[]) {
        entries.push({ url: 'https://evil.test/?token=stolen', open: true });
      },
    };
    assert.equal(tryResolveDesktopSiteUrl(foreignOnlyCtx, ORIGIN), undefined);
    assert.equal(resolveDesktopSiteUrl(foreignOnlyCtx, ORIGIN), ORIGIN);

    const customAuthCtx = {
      connection: {},
      emit(_scope: unknown, _event: string, origin: string, entries: { url: string; open: boolean }[]) {
        entries.push(
          { url: 'https://evil.test/?token=stolen', open: true },
          { url: 'not-a-valid-url', open: true },
          { url: `${origin}/sso/login`, open: true },
        );
      },
    };
    assert.equal(resolveDesktopSiteUrl(customAuthCtx, ORIGIN), `${ORIGIN}/sso/login`);
  });

  test('无入口提供者或仅有展示入口：tryResolve 返回 undefined，resolve 原样返回 origin', () => {
    assert.equal(tryResolveDesktopSiteUrl({ connection: {}, emit() {} }, ORIGIN), undefined);
    assert.equal(resolveDesktopSiteUrl({ connection: {}, emit() {} }, ORIGIN), ORIGIN);

    const displayOnlyCtx = {
      connection: {},
      emit(_scope: unknown, _event: string, origin: string, entries: { url: string; open: boolean }[]) {
        entries.push({ url: `${origin}/hidden`, open: false });
      },
    };
    assert.equal(tryResolveDesktopSiteUrl(displayOnlyCtx, ORIGIN), undefined);
    assert.equal(resolveDesktopSiteUrl(displayOnlyCtx, ORIGIN), ORIGIN);
  });

  test('connection / webServer / emit 缺失或 emit 抛错：不崩溃并安全兜底', () => {
    const noConnCtx = {
      emit(scope: unknown, event: string, origin: string, entries: { url: string; open: boolean }[]) {
        assert.equal(scope, null, 'webServer 缺失时应传 null 而非 undefined，匹配 Cordis EventsService._resolve');
        assert.equal(event, 'webserver/entry-url');
        entries.push({ url: `${origin}/?token=test-only`, open: true });
      },
    };
    assert.equal(resolveDesktopSiteUrl(noConnCtx, ORIGIN), `${ORIGIN}/?token=test-only`);

    assert.equal(resolveDesktopSiteUrl({ connection: {} }, ORIGIN), ORIGIN);
    assert.equal(
      resolveDesktopSiteUrl(
        {
          connection: {},
          emit() {
            throw new Error('listener boom');
          },
        },
        ORIGIN,
      ),
      ORIGIN,
    );
  });
});

describe('resolveWebServerOrigin —— 宿主监听地址解析', () => {
  test('优先使用 webServer.getOrigin()，缺失或抛错时回落 loopback', () => {
    assert.equal(
      resolveWebServerOrigin({ getOrigin: () => 'https://192.168.1.5:8443' }, 8443),
      'https://192.168.1.5:8443',
    );
    assert.equal(resolveWebServerOrigin({}, 8123), 'http://127.0.0.1:8123');
    assert.equal(
      resolveWebServerOrigin(
        {
          getOrigin() {
            throw new Error('zone id');
          },
        },
        8123,
      ),
      'http://127.0.0.1:8123',
    );
  });
});
