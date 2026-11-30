import { describe, it, expect, vi } from 'vitest';
import { parseSiteReport, SITE_REPORT_MAX_BYTES } from '@openldr/sync';
import { buildSiteReport, createSiteReportRunner, siteReportSourcesFrom, siteReportBuilderFor, type SiteReportSources } from './site-report-sender';

const NOW = new Date('2026-11-30T12:00:00.000Z');
const logger = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) as never;

function sources(over: Partial<SiteReportSources> = {}): SiteReportSources {
  return {
    version: '0.1.15',
    installKind: 'launcher',
    intervalMinutes: 15,
    mode: 'bidirectional',
    listBundles: async () => [{ id: 'lab-bench', version: '0.6.7', type: 'plugin', status: 'enabled' }],
    syncState: async () => ({
      mode: 'bidirectional',
      push: { lastSuccessAt: '2026-11-30T11:59:00.000Z', lastErrorAt: null, lastError: null, lastAttemptAt: null },
      pull: null,
      pendingPush: 2,
      oldestPendingAt: '2026-11-30T11:00:00.000Z',
      quarantined: 0,
      divergences: 0,
    }),
    diskFreeBytes: async () => 5_000_000_000,
    now: () => NOW,
    ...over,
  };
}

describe('buildSiteReport', () => {
  it('fills every field from the sources, and the result parses', async () => {
    const r = await buildSiteReport(sources(), logger());
    expect(r).toEqual({
      reportedAt: '2026-11-30T12:00:00.000Z',
      version: '0.1.15',
      installKind: 'launcher',
      intervalMinutes: 15,
      bundles: [{ id: 'lab-bench', version: '0.6.7', type: 'plugin', status: 'enabled' }],
      sync: {
        mode: 'bidirectional',
        push: { lastSuccessAt: '2026-11-30T11:59:00.000Z', lastErrorAt: null, lastError: null, lastAttemptAt: null },
        pull: null,
        pendingPush: 2,
        oldestPendingAt: '2026-11-30T11:00:00.000Z',
        quarantined: 0,
        divergences: 0,
      },
      diskFreeBytes: 5_000_000_000,
    });
    expect(parseSiteReport(r)).toEqual(r);
  });

  it('a statfs failure gives diskFreeBytes null, with a warn log', async () => {
    const log = logger();
    const r = await buildSiteReport(sources({ diskFreeBytes: async () => { throw new Error('ENOENT'); } }), log);
    expect(r.diskFreeBytes).toBeNull();
    expect((log as unknown as { warn: ReturnType<typeof vi.fn> }).warn).toHaveBeenCalled();
    expect(parseSiteReport(r)).not.toBeNull();
  });

  it('a failing bundle list gives an empty list', async () => {
    const r = await buildSiteReport(sources({ listBundles: async () => { throw new Error('db'); } }), logger());
    expect(r.bundles).toEqual([]);
    expect(parseSiteReport(r)).not.toBeNull();
  });

  it('a failing sync state gives zero counts and no directions, and keeps the configured mode', async () => {
    const r = await buildSiteReport(sources({ mode: 'push', syncState: async () => { throw new Error('db'); } }), logger());
    expect(r.sync).toEqual({ mode: 'push', push: null, pull: null, pendingPush: 0, oldestPendingAt: null, quarantined: 0, divergences: 0 });
    expect(parseSiteReport(r)).not.toBeNull();
  });

  it('clips what would make central refuse the report: long errors, long ids, too many bundles', async () => {
    const many = Array.from({ length: 600 }, (_, i) => ({ id: `p${i}`, version: '1.0.0', type: 'plugin' as const, status: 'enabled' }));
    many[0] = { id: 'x'.repeat(300), version: 'v'.repeat(300), type: 'plugin', status: 's'.repeat(300) };
    const r = await buildSiteReport(sources({
      listBundles: async () => many,
      syncState: async () => ({
        mode: 'push',
        push: { lastSuccessAt: null, lastErrorAt: '2026-11-30T11:00:00.000Z', lastError: 'e'.repeat(3000), lastAttemptAt: null },
        pull: null, pendingPush: 0, oldestPendingAt: null, quarantined: 0, divergences: 0,
      }),
    }), logger());
    expect(r.bundles).toHaveLength(500);
    expect(r.bundles[0].id).toHaveLength(200);
    expect(r.sync.push?.lastError).toHaveLength(2000);
    expect(parseSiteReport(r)).not.toBeNull();
  });
});

describe('siteReportSourcesFrom', () => {
  const deps = (over: Record<string, unknown> = {}) => ({
    version: '0.1.15',
    installKind: 'desktop' as const,
    intervalMinutes: 30,
    mode: 'bidirectional' as const,
    logger: logger(),
    plugins: { list: async () => [
      { id: 'lab-bench', version: '0.6.7', active: true, enabled: true },
      { id: 'lab-bench', version: '0.6.2', active: false, enabled: true },
      { id: 'old', version: '1.0.0', active: true, enabled: false },
    ] },
    forms: { list: async () => [{ artifactId: 'intake-form', version: '1.0.0' }] },
    packs: { list: async () => [{ artifactId: 'lab-profile', version: '0.1.0', status: 'installed' }] },
    sync: {
      status: async () => ({
        enabled: true, mode: 'bidirectional', centralUrl: 'u', siteId: 's', pendingPush: 4,
        push: { running: true, lastSeq: 10, lastSyncedAt: null, lastAttemptAt: null, lastSuccessAt: '2026-11-30T11:00:00.000Z', lastErrorAt: null, lastError: null },
        pull: null,
      }),
      listQuarantine: async () => [{ status: 'quarantined' }, { status: 'holding' }],
      listDivergences: async () => [{}, {}, {}],
    },
    oldestPending: async () => new Date('2026-11-30T09:00:00.000Z'),
    diskFree: async () => 123,
    now: () => NOW,
    ...over,
  });

  it('lists active plugins with their state, form templates and packs', async () => {
    const s = siteReportSourcesFrom(deps() as never);
    expect(await s.listBundles()).toEqual([
      { id: 'lab-bench', version: '0.6.7', type: 'plugin', status: 'enabled' },
      { id: 'old', version: '1.0.0', type: 'plugin', status: 'disabled' },
      { id: 'intake-form', version: '1.0.0', type: 'form-template', status: 'installed' },
      { id: 'lab-profile', version: '0.1.0', type: 'content-pack', status: 'installed' },
    ]);
  });

  it('reads sync state from the sync handle: counts only quarantined rows, every divergence', async () => {
    const s = siteReportSourcesFrom(deps() as never);
    expect(await s.syncState()).toEqual({
      mode: 'bidirectional',
      push: { lastSuccessAt: '2026-11-30T11:00:00.000Z', lastErrorAt: null, lastError: null, lastAttemptAt: null },
      pull: null,
      pendingPush: 4,
      oldestPendingAt: '2026-11-30T09:00:00.000Z',
      quarantined: 1,
      divergences: 3,
    });
  });

  it('passes on when each direction last tried', async () => {
    const base = deps();
    const s = siteReportSourcesFrom({ ...base, sync: { ...base.sync, status: async () => ({ ...(await base.sync.status()), push: { running: true, lastSeq: 1, lastSyncedAt: null, lastAttemptAt: '2026-11-30T11:59:00.000Z', lastSuccessAt: null, lastErrorAt: null, lastError: null } }) } } as never);
    expect((await s.syncState()).push?.lastAttemptAt).toBe('2026-11-30T11:59:00.000Z');
  });

  it('asks for the oldest waiting record only when something waits', async () => {
    const oldestPending = vi.fn(async () => new Date());
    const base = deps({ oldestPending });
    const s = siteReportSourcesFrom({ ...base, sync: { ...base.sync, status: async () => ({ ...(await base.sync.status()), pendingPush: 0 }) } } as never);
    expect((await s.syncState()).oldestPendingAt).toBeNull();
    expect(oldestPending).not.toHaveBeenCalled();
  });
});

describe('siteReportSourcesFrom: one failing read does not hide the others', () => {
  const base = () => ({
    version: '0.1.15', installKind: 'server' as const, intervalMinutes: 15, mode: 'push' as const, logger: logger(),
    plugins: { list: async () => [] }, forms: { list: async () => [] }, packs: { list: async () => [] },
    sync: {
      status: async () => ({
        enabled: true, mode: 'push', centralUrl: 'u', siteId: 's', pendingPush: 5,
        push: { running: true, lastSeq: 1, lastSyncedAt: null, lastAttemptAt: null, lastSuccessAt: '2026-11-30T10:00:00.000Z', lastErrorAt: '2026-11-30T11:00:00.000Z', lastError: 'central responded 503' },
        pull: null,
      }),
      listQuarantine: async () => [{ status: 'quarantined' }],
      listDivergences: async () => [{}],
    },
    oldestPending: async () => new Date('2026-11-30T09:00:00.000Z'),
    diskFree: async () => null,
    now: () => NOW,
  });

  it('a failing oldestPending query keeps the failed push, the counts and the mode', async () => {
    const r = await buildSiteReport(siteReportSourcesFrom({ ...base(), oldestPending: async () => { throw new Error('db'); } } as never), logger());
    expect(r.sync).toEqual({
      mode: 'push',
      push: { lastSuccessAt: '2026-11-30T10:00:00.000Z', lastErrorAt: '2026-11-30T11:00:00.000Z', lastError: 'central responded 503', lastAttemptAt: null },
      pull: null, pendingPush: 5, oldestPendingAt: null, quarantined: 1, divergences: 1,
    });
  });

  it('a failing quarantine list keeps the status and divergences', async () => {
    const b = base();
    const r = await buildSiteReport(siteReportSourcesFrom({ ...b, sync: { ...b.sync, listQuarantine: async () => { throw new Error('db'); } } } as never), logger());
    expect(r.sync.push?.lastError).toBe('central responded 503');
    expect(r.sync.quarantined).toBe(0);
    expect(r.sync.divergences).toBe(1);
  });

  it('a failing status keeps the configured mode and the counts', async () => {
    const b = base();
    const r = await buildSiteReport(siteReportSourcesFrom({ ...b, sync: { ...b.sync, status: async () => { throw new Error('db'); } } } as never), logger());
    expect(r.sync).toMatchObject({ mode: 'push', push: null, pendingPush: 0, quarantined: 1, divergences: 1 });
  });
});

describe('buildSiteReport keeps the sent body under the byte cap', () => {
  it('drops bundles from the end until the JSON fits, and keeps every health field', async () => {
    // Multibyte and escaped characters: each counts for more bytes than its length.
    const id = (i: number) => `é"\\${i}`.padEnd(200, 'ü');
    const many = Array.from({ length: 500 }, (_, i) => ({ id: id(i), version: 'v'.padEnd(200, 'ß'), type: 'form-template' as const, status: 'installed' }));
    const r = await buildSiteReport(sources({ listBundles: async () => many }), logger());
    const bytes = Buffer.byteLength(JSON.stringify(r), 'utf8');
    expect(bytes).toBeLessThanOrEqual(SITE_REPORT_MAX_BYTES);
    expect(r.bundles.length).toBeGreaterThan(0);
    expect(r.bundles.length).toBeLessThan(500);
    expect(r.bundles[0].id).toBe(id(0));
    expect(r.sync.pendingPush).toBe(2);
    expect(r.version).toBe('0.1.15');
    expect(parseSiteReport(r)).not.toBeNull();
  });

  it('leaves a report that already fits alone', async () => {
    const r = await buildSiteReport(sources(), logger());
    expect(r.bundles).toHaveLength(1);
  });
});

describe('siteReportBuilderFor', () => {
  const build = async () => ({ worker: { start() {}, stop() {}, trigger() {}, isRunning: () => false } });
  it('gives the report worker to the long-running server only', () => {
    expect(siteReportBuilderFor(true, build)).toBe(build);
    expect(siteReportBuilderFor(false, build)).toBeUndefined();
    expect(siteReportBuilderFor(undefined, build)).toBeUndefined();
  });
});

describe('createSiteReportRunner', () => {
  const report = async () => buildSiteReport(sources(), logger());

  it('posts the built report and returns drained', async () => {
    const post = vi.fn(async () => {});
    const runner = createSiteReportRunner({ build: report, post, getToken: async () => 'tok', logger: logger() });
    expect(await runner.runCycle()).toEqual({ outcome: 'drained', applied: 0 });
    expect(post).toHaveBeenCalledWith(await report(), 'tok');
  });

  it('a 404 (an older central) logs once at debug and returns drained', async () => {
    const log = logger() as unknown as { debug: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn> };
    const post = vi.fn(async () => { throw Object.assign(new Error('central responded 404'), { status: 404 }); });
    const runner = createSiteReportRunner({ build: report, post, getToken: async () => 'tok', logger: log as never });
    expect(await runner.runCycle()).toEqual({ outcome: 'drained', applied: 0 });
    expect(await runner.runCycle()).toEqual({ outcome: 'drained', applied: 0 });
    expect(log.debug).toHaveBeenCalledTimes(1);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it('another HTTP failure warns and returns drained', async () => {
    const log = logger() as unknown as { warn: ReturnType<typeof vi.fn> };
    const post = vi.fn(async () => { throw Object.assign(new Error('central responded 500'), { status: 500 }); });
    const runner = createSiteReportRunner({ build: report, post, getToken: async () => 'tok', logger: log as never });
    expect(await runner.runCycle()).toEqual({ outcome: 'drained', applied: 0 });
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it('a token failure returns drained without posting', async () => {
    const post = vi.fn(async () => {});
    const runner = createSiteReportRunner({ build: report, post, getToken: async () => { throw new Error('kc down'); }, logger: logger() });
    expect(await runner.runCycle()).toEqual({ outcome: 'drained', applied: 0 });
    expect(post).not.toHaveBeenCalled();
  });

  it('a build that throws returns drained without posting', async () => {
    const post = vi.fn(async () => {});
    const runner = createSiteReportRunner({ build: async () => { throw new Error('boom'); }, post, getToken: async () => 'tok', logger: logger() });
    expect(await runner.runCycle()).toEqual({ outcome: 'drained', applied: 0 });
    expect(post).not.toHaveBeenCalled();
  });
});
