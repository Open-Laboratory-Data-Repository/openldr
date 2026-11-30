import { describe, it, expect } from 'vitest';
import type { SiteReport } from '@openldr/sync';
import { siteHealth, listSiteHealth, getSiteHealth, directionOutcome } from './site-health';

const NOW = new Date('2026-11-30T12:00:00.000Z');
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);

function report(over: Partial<SiteReport> = {}, sync: Partial<SiteReport['sync']> = {}): SiteReport {
  return {
    reportedAt: '2026-11-30T11:59:00.000Z',
    version: '0.1.15',
    installKind: 'launcher',
    intervalMinutes: 15,
    bundles: [],
    sync: {
      mode: 'bidirectional',
      push: { lastSuccessAt: '2026-11-30T11:50:00.000Z', lastErrorAt: null, lastError: null, lastOkAt: null },
      pull: { lastSuccessAt: '2026-11-30T11:50:00.000Z', lastErrorAt: null, lastError: null, lastOkAt: null },
      pendingPush: 0,
      oldestPendingAt: null,
      quarantined: 0,
      divergences: 0,
      ...sync,
    },
    diskFreeBytes: null,
    ...over,
  };
}

describe('siteHealth', () => {
  it('is never with no report', () => {
    expect(siteHealth(null, null, NOW)).toBe('never');
  });

  it('is ok at 44 minutes with a 15-minute interval, and not-heard-from at 46', () => {
    expect(siteHealth(report(), minutesAgo(44), NOW)).toBe('ok');
    expect(siteHealth(report(), minutesAgo(46), NOW)).toBe('not-heard-from');
  });

  it("judges staleness by central's receive time, not the site's clock", () => {
    const future = report({ reportedAt: '2027-11-30T12:00:00.000Z' });
    expect(siteHealth(future, minutesAgo(120), NOW)).toBe('not-heard-from');
  });

  it('is warning when a direction failed after its last success', () => {
    const r = report({}, { pull: { lastSuccessAt: '2026-11-30T11:00:00.000Z', lastErrorAt: '2026-11-30T11:30:00.000Z', lastError: 'x', lastOkAt: null } });
    expect(siteHealth(r, minutesAgo(1), NOW)).toBe('warning');
  });

  it('is warning when a direction failed and never succeeded', () => {
    const r = report({}, { push: { lastSuccessAt: null, lastErrorAt: '2026-11-30T11:30:00.000Z', lastError: 'x', lastOkAt: null } });
    expect(siteHealth(r, minutesAgo(1), NOW)).toBe('warning');
  });

  it('is ok when the last error is older than the last success', () => {
    const r = report({}, { pull: { lastSuccessAt: '2026-11-30T11:30:00.000Z', lastErrorAt: '2026-11-30T11:00:00.000Z', lastError: 'x', lastOkAt: null } });
    expect(siteHealth(r, minutesAgo(1), NOW)).toBe('ok');
  });

  it('compares times across zones as instants', () => {
    // 13:30+03:00 is 10:30Z, before the 11:00Z success.
    const r = report({}, { pull: { lastSuccessAt: '2026-11-30T11:00:00Z', lastErrorAt: '2026-11-30T13:30:00+03:00', lastError: 'x', lastOkAt: null } });
    expect(siteHealth(r, minutesAgo(1), NOW)).toBe('ok');
  });

  it('keeps precision past the millisecond: later, earlier and equal instants', () => {
    const at = (success: string, error: string) =>
      siteHealth(report({}, { pull: { lastSuccessAt: success, lastErrorAt: error, lastError: 'x', lastOkAt: null } }), minutesAgo(1), NOW);
    expect(at('2026-11-30T10:00:00.123001Z', '2026-11-30T10:00:00.123999Z')).toBe('warning');
    expect(at('2026-11-30T10:00:00.123999Z', '2026-11-30T10:00:00.123001Z')).toBe('ok');
    expect(at('2026-11-30T10:00:00.123456789Z', '2026-11-30T10:00:00.123456789Z')).toBe('ok');
    expect(at('2026-11-30T10:00:00.1234Z', '2026-11-30T10:00:00.12341Z')).toBe('warning');
    // Same instant written two ways: an error at the very time of the success is not later.
    expect(at('2026-11-30T10:00:00Z', '2026-11-30T13:00:00.000000+03:00')).toBe('ok');
  });

  // Found in the live check, corrected by Codex #595: a quiet cycle that works records no success
  // (only moved records do). An error is cleared by a later cycle that FINISHED without failing
  // (lastOkAt), never by one that only started.
  it('previous failure, retry in flight: still warning; retry finished with zero records: ok', () => {
    const inFlight = report({}, { pull: { lastSuccessAt: null, lastErrorAt: '2026-11-30T11:00:00Z', lastError: '403', lastOkAt: null } });
    expect(siteHealth(inFlight, minutesAgo(1), NOW)).toBe('warning');
    const finished = report({}, { pull: { lastSuccessAt: null, lastErrorAt: '2026-11-30T11:00:00Z', lastError: '403', lastOkAt: '2026-11-30T11:01:00Z' } });
    expect(siteHealth(finished, minutesAgo(1), NOW)).toBe('ok');
  });

  it('is warning when the error came after the last finished cycle', () => {
    const r = report({}, { pull: { lastSuccessAt: null, lastErrorAt: '2026-11-30T11:05:01Z', lastError: 'x', lastOkAt: '2026-11-30T11:05:00Z' } });
    expect(siteHealth(r, minutesAgo(1), NOW)).toBe('warning');
  });

  it('is warning with a quarantined record or a divergence', () => {
    expect(siteHealth(report({}, { quarantined: 1 }), minutesAgo(1), NOW)).toBe('warning');
    expect(siteHealth(report({}, { divergences: 2 }), minutesAgo(1), NOW)).toBe('warning');
  });

  it('puts not-heard-from ahead of warning', () => {
    expect(siteHealth(report({}, { quarantined: 1 }), minutesAgo(60), NOW)).toBe('not-heard-from');
  });
});

function fakeCtx(sites: { siteId: string; name: string | null; status: 'active' | 'revoked' }[], reports: { siteId: string; report: unknown; receivedAt: Date }[]) {
  return {
    syncSites: { list: async () => sites.map((s) => ({ ...s, clientId: `sync-${s.siteId}`, enrolledAt: '', enrolledBy: null, signingPublicKey: null })) },
    syncSiteReports: {
      list: async () => reports,
      get: async (id: string) => reports.find((r) => r.siteId === id),
    },
  } as never;
}

describe('listSiteHealth', () => {
  it('lists every enrolled site, with its report when it has one', async () => {
    const ctx = fakeCtx(
      [{ siteId: 'lab-a', name: 'Lab A', status: 'active' }, { siteId: 'lab-b', name: null, status: 'revoked' }],
      [{ siteId: 'lab-a', report: report(), receivedAt: minutesAgo(5) }],
    );
    const rows = await listSiteHealth(ctx, NOW);
    expect(rows).toEqual([
      { siteId: 'lab-a', name: 'Lab A', status: 'active', health: 'ok', receivedAt: minutesAgo(5).toISOString(), report: report(),
        directions: { push: { failed: false, workedAt: '2026-11-30T11:50:00.000Z' }, pull: { failed: false, workedAt: '2026-11-30T11:50:00.000Z' } } },
      { siteId: 'lab-b', name: null, status: 'revoked', health: 'never', receivedAt: null, report: null, directions: null },
    ]);
  });

  it('treats a stored report that no longer parses as none, but keeps when it arrived', async () => {
    const ctx = fakeCtx([{ siteId: 'lab-a', name: null, status: 'active' }], [{ siteId: 'lab-a', report: { version: 1 }, receivedAt: minutesAgo(5) }]);
    const [row] = await listSiteHealth(ctx, NOW);
    expect(row.report).toBeNull();
    expect(row.health).toBe('never');
    expect(row.receivedAt).toBe(minutesAgo(5).toISOString());
  });

  it('leaves out a report from a site that is no longer enrolled', async () => {
    const ctx = fakeCtx([], [{ siteId: 'gone', report: report(), receivedAt: minutesAgo(5) }]);
    expect(await listSiteHealth(ctx, NOW)).toEqual([]);
  });
});

describe('getSiteHealth', () => {
  it('returns one row, or undefined for an unknown site', async () => {
    const ctx = fakeCtx([{ siteId: 'lab-a', name: null, status: 'active' }], [{ siteId: 'lab-a', report: report(), receivedAt: minutesAgo(50) }]);
    expect((await getSiteHealth(ctx, 'lab-a', NOW))?.health).toBe('not-heard-from');
    expect(await getSiteHealth(ctx, 'nope', NOW)).toBeUndefined();
  });
});

// Codex #599: one rule for health, the CLI and Studio. Central works out each direction's outcome and
// sends it; the CLI and Studio only show it.
describe('directionOutcome', () => {
  const d = (over: Record<string, string | null>) => ({ lastSuccessAt: null, lastErrorAt: null, lastError: null, lastOkAt: null, ...over });

  it('is null for a direction that is off', () => {
    expect(directionOutcome(null)).toBeNull();
  });

  it('a later sub-millisecond error in the same millisecond is the latest outcome', () => {
    const o = directionOutcome(d({ lastOkAt: '2026-11-30T10:00:00.123001Z', lastErrorAt: '2026-11-30T10:00:00.123999Z', lastError: 'x' }));
    expect(o).toEqual({ failed: true, workedAt: '2026-11-30T10:00:00.123001Z' });
    const r = report({}, { pull: d({ lastOkAt: '2026-11-30T10:00:00.123001Z', lastErrorAt: '2026-11-30T10:00:00.123999Z', lastError: 'x' }) as never });
    expect(siteHealth(r, minutesAgo(1), NOW)).toBe('warning');
  });

  it('an error at the same instant as a finished cycle counts as failed, as health does', () => {
    expect(directionOutcome(d({ lastOkAt: '2026-11-30T10:00:00.123Z', lastErrorAt: '2026-11-30T10:00:00.123Z', lastError: 'x' }))?.failed).toBe(true);
  });

  it('an error at the same instant as a success counts as cleared, as health does', () => {
    expect(directionOutcome(d({ lastSuccessAt: '2026-11-30T10:00:00.123Z', lastErrorAt: '2026-11-30T10:00:00.123Z', lastError: 'x' }))?.failed).toBe(false);
  });

  it('workedAt is the later of a success and a finished cycle, past the millisecond', () => {
    expect(directionOutcome(d({ lastSuccessAt: '2026-11-30T10:00:00.123999Z', lastOkAt: '2026-11-30T10:00:00.123001Z' }))?.workedAt).toBe('2026-11-30T10:00:00.123999Z');
    expect(directionOutcome(d({}))).toEqual({ failed: false, workedAt: null });
  });

  it('listSiteHealth sends each direction outcome with the row, or null with no report', async () => {
    const ctx = fakeCtx(
      [{ siteId: 'lab-a', name: null, status: 'active' }, { siteId: 'lab-b', name: null, status: 'active' }],
      [{ siteId: 'lab-a', report: report(), receivedAt: minutesAgo(1) }],
    );
    const [a, b] = await listSiteHealth(ctx, NOW);
    expect(a.directions).toEqual({ push: { failed: false, workedAt: '2026-11-30T11:50:00.000Z' }, pull: { failed: false, workedAt: '2026-11-30T11:50:00.000Z' } });
    expect(b.directions).toBeNull();
  });
});
