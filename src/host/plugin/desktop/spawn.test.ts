/**
 * 桌面 Helper 启动鉴权与监听地址的回归测试（Issue #5：DSH 0.2.3-alpha.2 移除 ctx.connection.authenticatedUrl）。
 *
 * 覆盖：
 *   - DSH <= 0.2.2 / 独立模式：继续走 ctx.connection.authenticatedUrl；
 *   - DSH >= 0.2.3-alpha.2：ctx.connection 缺失 authenticatedUrl 时走 webserver/entry-url，不再抛 TypeError；
 *   - 启动竞态：dsh-host-authentication-token 异步激活尚未挂监听时，等待一次 loader.await() 再解析令牌地址；
 *   - 取消安全：等待 loader.await() 期间 stopHelper()，恢复回调绝不误拉起 Helper；
 *   - 监听地址：优先跟随 ctx.webServer.getOrigin()，抛错或缺省时回落 loopback。
 *
 * 跑法：node --experimental-strip-types --import ./scripts/test-register.mjs --test src/host/plugin/desktop/spawn.test.ts
 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { createDesktopSpawn, type DesktopSpawnInput, type HelperSpawnOptions } from './spawn.ts';

interface SpawnCapture {
  options: HelperSpawnOptions;
  started: number;
  stopped: string[];
}

const silentLog: DesktopSpawnInput['log'] = {
  file: '',
  isFileLogger: true,
  info: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
  flush: async () => {},
  dispose: () => {},
};

const noopRoute = async () => ({ kind: 'none' as const });

function createInput(ctx: unknown, captures: SpawnCapture[]): DesktopSpawnInput {
  return {
    ctx,
    getHandlePetRoute: () => noopRoute,
    log: silentLog,
    reportDownload: () => {},
    thumbUserRoot: '/tmp/thumbs',
    getHasDesktopPet: () => true,
    desktopPetList: () => [{ id: 'main', size: 462 }],
    getTrayOn: () => true,
    createHelper: (options: HelperSpawnOptions) => {
      const record: SpawnCapture = { options, started: 0, stopped: [] };
      captures.push(record);
      return {
        start() {
          record.started += 1;
        },
        stop(reason = '') {
          record.stopped.push(reason);
        },
        async stopAndWait(reason = '') {
          record.stopped.push(reason);
        },
      };
    },
  };
}

describe('createDesktopSpawn —— DSH 0.2.3-alpha.2 鉴权兼容与启动时序', () => {
  let savedElectronPath: string | undefined;
  let savedInProcess: string | undefined;
  let savedDesktopForce: string | undefined;

  beforeEach(() => {
    savedElectronPath = process.env.DSH_PET_ELECTRON_PATH;
    savedInProcess = process.env.DSH_PET_IN_PROCESS;
    savedDesktopForce = process.env.DSH_PET_DESKTOP_FORCE;
    // 指向已存在的可执行文件，短路 Electron 下载，直达 launchHelper
    process.env.DSH_PET_ELECTRON_PATH = process.execPath;
    delete process.env.DSH_PET_IN_PROCESS;
    process.env.DSH_PET_DESKTOP_FORCE = '1';
  });

  afterEach(() => {
    if (savedElectronPath === undefined) delete process.env.DSH_PET_ELECTRON_PATH;
    else process.env.DSH_PET_ELECTRON_PATH = savedElectronPath;
    if (savedInProcess === undefined) delete process.env.DSH_PET_IN_PROCESS;
    else process.env.DSH_PET_IN_PROCESS = savedInProcess;
    if (savedDesktopForce === undefined) delete process.env.DSH_PET_DESKTOP_FORCE;
    else process.env.DSH_PET_DESKTOP_FORCE = savedDesktopForce;
  });

  test('DSH 0.2.3-alpha.2：ctx.connection 无 authenticatedUrl 时改从 webserver/entry-url 收集令牌地址', () => {
    const captures: SpawnCapture[] = [];
    const webServer = { port: 8123, getOrigin: () => 'http://127.0.0.1:8123' };
    const ctx = {
      webServer,
      connection: {},
      emit(
        scope: unknown,
        event: string,
        origin: string,
        entries: Array<{ label: string; url: string; open: boolean }>,
      ) {
        if (scope === webServer && event === 'webserver/entry-url') {
          entries.push({ label: 'dsh web', url: `${origin}/?token=dsh-023-token`, open: true });
        }
      },
    };

    const spawn = createDesktopSpawn(createInput(ctx, captures));
    spawn.startHelper();

    assert.equal(captures.length, 1, 'Helper 应成功启动，不得抛 ctx.connection.authenticatedUrl is not a function');
    assert.equal(captures[0]?.started, 1);
    assert.equal(captures[0]?.options.env?.DSH_PET_SITE_URL, 'http://127.0.0.1:8123/?token=dsh-023-token');
    assert.equal(captures[0]?.options.env?.DSH_PET_CONFIG_URL, 'http://127.0.0.1:8123/dsh-pet-dshwe-7340/config');
  });

  test('DSH <= 0.2.2：保留 ctx.connection.authenticatedUrl 旧路径', () => {
    const captures: SpawnCapture[] = [];
    const connection = {
      authenticatedUrl(origin: string) {
        assert.equal(this, connection);
        return `${origin}/?token=legacy-022-token`;
      },
    };
    const ctx = {
      webServer: { port: 8124 },
      connection,
    };

    const spawn = createDesktopSpawn(createInput(ctx, captures));
    spawn.startHelper();

    assert.equal(captures.length, 1);
    assert.equal(captures[0]?.options.env?.DSH_PET_SITE_URL, 'http://127.0.0.1:8124/?token=legacy-022-token');
  });

  test('监听地址：跟随 webServer.getOrigin()，抛错时回落 loopback', () => {
    const lanCaptures: SpawnCapture[] = [];
    const lanWebServer = { port: 9000, getOrigin: () => 'http://192.168.1.10:9000' };
    const lanCtx = {
      webServer: lanWebServer,
      connection: {},
      emit(scope: unknown, event: string, origin: string, entries: Array<{ url: string; open: boolean }>) {
        if (scope === lanWebServer && event === 'webserver/entry-url') {
          entries.push({ url: `${origin}/?token=lan-token`, open: true });
        }
      },
    };
    createDesktopSpawn(createInput(lanCtx, lanCaptures)).startHelper();
    assert.equal(lanCaptures.length, 1);
    assert.equal(lanCaptures[0]?.options.env?.DSH_PET_SITE_URL, 'http://192.168.1.10:9000/?token=lan-token');
    assert.equal(lanCaptures[0]?.options.env?.DSH_PET_CONFIG_URL, 'http://192.168.1.10:9000/dsh-pet-dshwe-7340/config');

    const fallbackCaptures: SpawnCapture[] = [];
    const throwingWebServer = {
      port: 9001,
      getOrigin: () => {
        throw new Error('zone id unsupported');
      },
    };
    const fallbackCtx = {
      webServer: throwingWebServer,
      connection: { authenticatedUrl: (origin: string) => `${origin}/?token=fb` },
    };
    createDesktopSpawn(createInput(fallbackCtx, fallbackCaptures)).startHelper();
    assert.equal(fallbackCaptures.length, 1);
    assert.equal(fallbackCaptures[0]?.options.env?.DSH_PET_SITE_URL, 'http://127.0.0.1:9001/?token=fb');
  });

  test('启动竞态：host-authentication-token 尚未就绪时等待一次 loader.await() 后再取令牌地址', async () => {
    const captures: SpawnCapture[] = [];
    let authReady = false;
    let resolveLoader!: () => void;
    const loaderReady = new Promise<void>((resolve) => {
      resolveLoader = resolve;
    });
    const webServer = { port: 8125 };
    const ctx = {
      webServer,
      connection: {},
      get(name: string) {
        if (name === 'loader') return { await: () => loaderReady };
        if (name === 'webServer') return webServer;
        if (name === 'connection') return ctx.connection;
        return undefined;
      },
      emit(_scope: unknown, event: string, origin: string, entries: Array<{ url: string; open: boolean }>) {
        if (event === 'webserver/entry-url' && authReady) {
          entries.push({ url: `${origin}/?token=delayed-token`, open: true });
        }
      },
    };

    const spawn = createDesktopSpawn(createInput(ctx, captures));
    spawn.startHelper();
    assert.equal(captures.length, 0, 'token 尚未就绪时应先等待 loader.await()，不提前以裸 origin 拉起');

    authReady = true;
    resolveLoader();
    await loaderReady;
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(captures.length, 1, 'loader 就绪后应立即拉起 Helper');
    assert.equal(captures[0]?.options.env?.DSH_PET_SITE_URL, 'http://127.0.0.1:8125/?token=delayed-token');
  });

  test('无令牌提供者：loader.await() 结束后回落裸 origin 并正常拉起 Helper', async () => {
    const captures: SpawnCapture[] = [];
    const loaderReady = Promise.resolve();
    const webServer = { port: 8126 };
    const ctx = {
      webServer,
      connection: {},
      get(name: string) {
        if (name === 'loader') return { await: () => loaderReady };
        if (name === 'webServer') return webServer;
        if (name === 'connection') return ctx.connection;
        return undefined;
      },
      emit() {},
    };

    const spawn = createDesktopSpawn(createInput(ctx, captures));
    spawn.startHelper();
    await loaderReady;
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(captures.length, 1);
    assert.equal(captures[0]?.options.env?.DSH_PET_SITE_URL, 'http://127.0.0.1:8126');
  });

  test('等待 loader.await() 期间 stopHelper()：取消挂起启动，绝不误拉起 Helper', async () => {
    const captures: SpawnCapture[] = [];
    let resolveLoader!: () => void;
    const loaderReady = new Promise<void>((resolve) => {
      resolveLoader = resolve;
    });
    const webServer = { port: 8127 };
    const ctx = {
      webServer,
      connection: {},
      get(name: string) {
        if (name === 'loader') return { await: () => loaderReady };
        if (name === 'webServer') return webServer;
        if (name === 'connection') return ctx.connection;
        return undefined;
      },
      emit() {},
    };

    const spawn = createDesktopSpawn(createInput(ctx, captures));
    spawn.startHelper();
    spawn.stopHelper('test-stop');
    resolveLoader();
    await loaderReady;
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(captures.length, 0, 'stopHelper 之后 loader.await() 结束也不得再拉起 Helper');
  });
});
