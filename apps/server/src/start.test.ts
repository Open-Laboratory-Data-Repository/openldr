import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '@openldr/config';
import type { Logger } from '@openldr/core';

// startServer needs a database, so these tests swap every resource it opens for a fake. The real
// boot against Postgres is proved by hand (see the Task 4 report), not here.
const fakes = vi.hoisted(() => {
  const calls: string[] = [];
  const state = { holdWatch: false, listenError: undefined as Error | undefined, ingestError: undefined as Error | undefined, recordError: undefined as Error | undefined };
  const extra = (): string[] => [];
  const ctx = {
    logger: { warn: () => {}, info: () => {}, error: () => {} },
    audit: {},
    appSettings: { name: 'the app settings' },
    updateCheck: {},
    reportScheduler: { reconcile: async () => {} },
    pluginScheduleRunner: { reconcile: async () => {} },
    workflows: {
      store: { list: async () => [] },
      runner: { setIngestWorkflowIds: () => {}, setEventWorkflowIds: () => {}, reconcile: async () => {} },
      listeners: { reconcile: async () => {} },
    },
    close: async () => { calls.push('context closed'); },
  };
  const app = {
    listen: async () => {
      calls.push('listen');
      if (state.listenError) throw state.listenError;
      return 'http://127.0.0.1:3991';
    },
    close: async () => { calls.push('app closed'); },
  };
  const ingest = {
    eventing: {},
    startWorker: () => ({ stop: async () => { calls.push('worker stopped'); } }),
    close: async () => { calls.push('ingest closed'); },
  };
  return { calls, state, ctx, app, ingest, extra, releaseWatch: (() => {}) as () => void };
});

vi.mock('@openldr/bootstrap', () => ({
  createAppContext: vi.fn(async () => { fakes.calls.push('context opened'); return fakes.ctx; }),
  createIngestContext: vi.fn(async () => {
    if (fakes.state.ingestError) throw fakes.state.ingestError;
    fakes.calls.push('ingest opened');
    return fakes.ingest;
  }),
  createDbContext: vi.fn(async () => { throw new Error('createDbContext is not expected in these tests'); }),
  seedDatabase: vi.fn(),
  seedEssentials: vi.fn(async () => ({ formsSeeded: 0, workflowsSeeded: 0, connectorsSeeded: 0, valueSetsImported: 0 })),
  drainCrashMarkersToAudit: vi.fn(async () => {}),
  finishUpdateAtStart: vi.fn(async (_ctx: unknown, phase: string) => { fakes.calls.push(`update ${phase}`); }),
  startUpdateCheck: vi.fn(() => () => { fakes.calls.push('update check stopped'); }),
  startBackupWatch: vi.fn(() => { fakes.calls.push('backup watch started'); return async () => { fakes.calls.push('backup watch stopped'); }; }),
  startUpdateWatch: vi.fn(() => { fakes.calls.push('update watch started'); return async () => { if (fakes.state.holdWatch) await new Promise<void>((r) => { fakes.releaseWatch = r; }); fakes.calls.push('update watch stopped'); }; }),
  nodeExtraCertificates: vi.fn(() => fakes.extra),
  recordLoadedTrust: vi.fn(async () => {
    fakes.calls.push('trust recorded');
    if (fakes.state.recordError) throw fakes.state.recordError;
  }),
}));
vi.mock('./app', () => ({ buildApp: vi.fn(async () => { fakes.calls.push('app built'); return fakes.app; }) }));
vi.mock('./register-event-handlers', () => ({ registerEventHandlers: vi.fn(async () => {}) }));

const cfg = {
  MIGRATE_ON_START: false,
  SEED_ON_START: false,
  PLUGIN_CRASH_LOG_DIR: '/nonexistent/crash-dir',
  PORT: 3991,
  LISTEN_HOST: '127.0.0.1',
} as unknown as Config;
const logger = { info: () => {}, warn: () => {}, error: () => {} } as unknown as Logger;

beforeEach(() => {
  fakes.calls.length = 0;
  fakes.state.listenError = undefined;
  fakes.state.ingestError = undefined;
  fakes.state.recordError = undefined;
});

describe('importing start', () => {
  it('exports startServer and does not run it on import', async () => {
    const bootstrap = await import('@openldr/bootstrap');
    const { buildApp } = await import('./app');
    const mod = await import('./start');
    expect(typeof mod.startServer).toBe('function');
    expect(bootstrap.createAppContext).not.toHaveBeenCalled();
    expect(bootstrap.createDbContext).not.toHaveBeenCalled();
    expect(buildApp).not.toHaveBeenCalled();
    expect(fakes.calls).toEqual([]);
  });

  it('installs no signal or crash handlers on import', async () => {
    // The test above already imported ./start, and vitest caches modules within a file. Reset the
    // cache so this import runs the module's top-level code again.
    vi.resetModules();
    const events = ['SIGTERM', 'SIGINT', 'uncaughtException', 'unhandledRejection'] as const;
    const before = events.map((e) => process.listenerCount(e));
    await import('./start');
    expect(events.map((e) => process.listenerCount(e))).toEqual(before);
  });
});

describe('startServer', () => {
  it('listens on LISTEN_HOST and PORT and returns the address', async () => {
    const listen = vi.spyOn(fakes.app, 'listen');
    const { startServer } = await import('./start');
    const server = await startServer(cfg, logger);
    expect(listen).toHaveBeenCalledWith({ port: 3991, host: '127.0.0.1' });
    expect(server.address).toBe('http://127.0.0.1:3991');
    expect(server.context).toBe(fakes.ctx);
    await server.close();
    listen.mockRestore();
  });

  // Central management slice 4: an update approved before this start ends before the app answers.
  // Codex #719: a success ends only once the server listens, so the helper sees it started.
  it('settles an update at boot before the app is built, and ends a success only after it listens', async () => {
    const bootstrap = await import('@openldr/bootstrap');
    vi.mocked(bootstrap.finishUpdateAtStart).mockClear();
    const listen = vi.spyOn(fakes.app, 'listen').mockImplementation(async () => { fakes.calls.push('listening'); return 'http://127.0.0.1:3991'; });
    const { startServer } = await import('./start');
    const server = await startServer(cfg, logger);
    expect(bootstrap.finishUpdateAtStart).toHaveBeenNthCalledWith(1, fakes.ctx, 'boot');
    expect(bootstrap.finishUpdateAtStart).toHaveBeenNthCalledWith(2, fakes.ctx, 'listening');
    expect(fakes.calls.indexOf('update boot')).toBeLessThan(fakes.calls.indexOf('app built'));
    expect(fakes.calls.indexOf('listening')).toBeLessThan(fakes.calls.indexOf('update listening'));
    await server.close();
    listen.mockRestore();
  });

  // Slice 5: a Docker server settles an update while it runs, from once it listens until it closes.
  it('starts the running update check after it listens, and stops it on close', async () => {
    const listen = vi.spyOn(fakes.app, 'listen').mockImplementation(async () => { fakes.calls.push('listening'); return 'http://127.0.0.1:3991'; });
    const { startServer } = await import('./start');
    const server = await startServer(cfg, logger);
    expect(fakes.calls.indexOf('update listening')).toBeLessThan(fakes.calls.indexOf('update watch started'));
    // A check still running is drained before anything closes (Codex #769): while the stop is held
    // open, nothing has closed; once it ends, the rest closes after it.
    fakes.state.holdWatch = true;
    const closing = server.close();
    await new Promise((r) => setTimeout(r, 20));
    expect(fakes.calls).not.toContain('context closed');
    fakes.releaseWatch();
    await closing;
    fakes.state.holdWatch = false;
    expect(fakes.calls.indexOf('update watch stopped')).toBeLessThan(fakes.calls.indexOf('context closed'));
    expect(fakes.calls.indexOf('update listening')).toBeLessThan(fakes.calls.indexOf('backup watch started'));
    expect(fakes.calls.indexOf('backup watch stopped')).toBeGreaterThan(-1);
    expect(fakes.calls.indexOf('backup watch stopped')).toBeLessThan(fakes.calls.indexOf('context closed'));
    listen.mockRestore();
  });

  it('a listen that fails never ends the update as a success', async () => {
    const bootstrap = await import('@openldr/bootstrap');
    vi.mocked(bootstrap.finishUpdateAtStart).mockClear();
    fakes.state.listenError = Object.assign(new Error('listen EADDRINUSE'), { code: 'EADDRINUSE' });
    const { startServer } = await import('./start');
    await expect(startServer(cfg, logger)).rejects.toThrow('EADDRINUSE');
    expect(bootstrap.finishUpdateAtStart).toHaveBeenCalledWith(fakes.ctx, 'boot');
    expect(bootstrap.finishUpdateAtStart).not.toHaveBeenCalledWith(fakes.ctx, 'listening');
  });

  it('records the extra certificates this process loaded, before it listens', async () => {
    const bootstrap = await import('@openldr/bootstrap');
    const { startServer } = await import('./start');
    const before = Date.now();
    const server = await startServer(cfg, logger);
    const [settings, extra, now] = vi.mocked(bootstrap.recordLoadedTrust).mock.lastCall!;
    expect(settings).toBe(fakes.ctx.appSettings);
    expect(extra).toBe(fakes.extra);
    expect(now.getTime()).toBeGreaterThanOrEqual(before);
    expect(fakes.calls.indexOf('trust recorded')).toBeGreaterThan(-1);
    expect(fakes.calls.indexOf('trust recorded')).toBeLessThan(fakes.calls.indexOf('listen'));
    await server.close();
  });

  it('does not start when the record cannot be written, and closes what it opened', async () => {
    // The record of an earlier start would stay, and a certificate that start had loaded would
    // show as in use on this one.
    fakes.state.recordError = new Error('settings table is not there');
    const { startServer } = await import('./start');
    await expect(startServer(cfg, logger)).rejects.toThrow('settings table is not there');
    expect(fakes.calls).not.toContain('listen');
    const after = fakes.calls.slice(fakes.calls.indexOf('trust recorded') + 1);
    expect([...after].sort()).toEqual(['app closed', 'context closed', 'ingest closed', 'update check stopped', 'worker stopped'].sort());
  });

  it('asks for the three queue workers, the sync start and the import driver only the server runs', async () => {
    const bootstrap = await import('@openldr/bootstrap');
    const { startServer } = await import('./start');
    const server = await startServer(cfg, logger);
    expect(bootstrap.createAppContext).toHaveBeenLastCalledWith(cfg, {
      runFacilityImportWorker: true, runFacilityJobWorker: true, runTerminologyIngestWorker: true, runDatasetRefresher: true,
      startSyncWorkers: true, runImportDriver: true,
    });
    await server.close();
  });

  it('installs no signal or crash handlers when it runs', async () => {
    const events = ['SIGTERM', 'SIGINT', 'uncaughtException', 'unhandledRejection'] as const;
    const before = events.map((e) => process.listenerCount(e));
    const { startServer } = await import('./start');
    const server = await startServer(cfg, logger);
    expect(events.map((e) => process.listenerCount(e))).toEqual(before);
    await server.close();
  });

  it('close is safe to call twice: same promise, each shutdown step runs once', async () => {
    const { startServer } = await import('./start');
    const server = await startServer(cfg, logger);
    fakes.calls.length = 0;
    const first = server.close();
    const second = server.close();
    expect(second).toBe(first);
    await first;
    await server.close();
    expect(fakes.calls.filter((c) => c === 'update check stopped')).toHaveLength(1);
    expect(fakes.calls.filter((c) => c === 'app closed')).toHaveLength(1);
    expect(fakes.calls.filter((c) => c === 'worker stopped')).toHaveLength(1);
    expect(fakes.calls.filter((c) => c === 'ingest closed')).toHaveLength(1);
    expect(fakes.calls.filter((c) => c === 'context closed')).toHaveLength(1);
  });

  it('rejects when the port is taken, after closing everything it opened', async () => {
    const taken = Object.assign(new Error('listen EADDRINUSE: address already in use 127.0.0.1:3991'), { code: 'EADDRINUSE' });
    fakes.state.listenError = taken;
    const { startServer } = await import('./start');
    await expect(startServer(cfg, logger)).rejects.toBe(taken);
    const afterListen = fakes.calls.slice(fakes.calls.indexOf('listen') + 1);
    expect([...afterListen].sort()).toEqual(
      ['app closed', 'context closed', 'ingest closed', 'update check stopped', 'worker stopped'].sort(),
    );
    // Dependencies close after the things that use them.
    expect(afterListen.indexOf('ingest closed')).toBeGreaterThan(afterListen.indexOf('worker stopped'));
    expect(afterListen.indexOf('context closed')).toBeGreaterThan(afterListen.indexOf('ingest closed'));
  });

  it('closes the app context when a later startup step throws', async () => {
    const boom = new Error('ingest down');
    fakes.state.ingestError = boom;
    const { startServer } = await import('./start');
    await expect(startServer(cfg, logger)).rejects.toBe(boom);
    expect(fakes.calls).toEqual(['context opened', 'context closed']);
  });
});
