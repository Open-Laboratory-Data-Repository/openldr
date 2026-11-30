import { describe, expect, it } from 'vitest';
import { parseSiteReport, SITE_REPORT_MAX_BUNDLES, type SiteReport } from './site-report';

const full = (): SiteReport => ({
  reportedAt: '2026-11-30T10:00:00.000Z',
  version: '0.1.15',
  installKind: 'desktop',
  intervalMinutes: 15,
  bundles: [
    { id: 'lab-bench', version: '0.6.7', type: 'plugin', status: 'enabled' },
    { id: 'lab-profile', version: '0.1.0', type: 'content-pack', status: 'installed' },
  ],
  sync: {
    mode: 'bidirectional',
    push: { lastSuccessAt: '2026-11-30T09:59:00.000Z', lastErrorAt: null, lastError: null, lastAttemptAt: null },
    pull: { lastSuccessAt: null, lastErrorAt: '2026-11-30T09:58:00.000Z', lastError: 'central unreachable', lastAttemptAt: null },
    pendingPush: 3,
    oldestPendingAt: '2026-11-30T09:00:00.000Z',
    quarantined: 0,
    divergences: 1,
  },
  diskFreeBytes: 12_345_678_901,
});

describe('parseSiteReport', () => {
  it('parses a full report', () => {
    expect(parseSiteReport(full())).toEqual(full());
  });

  it('rejects a non-object', () => {
    expect(parseSiteReport(null)).toBeNull();
    expect(parseSiteReport('report')).toBeNull();
    expect(parseSiteReport([full()])).toBeNull();
  });

  it('rejects an unknown installKind', () => {
    expect(parseSiteReport({ ...full(), installKind: 'vm' })).toBeNull();
  });

  it('rejects intervalMinutes 0 and 1441', () => {
    expect(parseSiteReport({ ...full(), intervalMinutes: 0 })).toBeNull();
    expect(parseSiteReport({ ...full(), intervalMinutes: 1441 })).toBeNull();
    expect(parseSiteReport({ ...full(), intervalMinutes: 1.5 })).toBeNull();
  });

  it('rejects 501 bundles', () => {
    const b = { id: 'p', version: '1.0.0', type: 'plugin', status: 'enabled' };
    expect(parseSiteReport({ ...full(), bundles: Array(SITE_REPORT_MAX_BUNDLES).fill(b) })).not.toBeNull();
    expect(parseSiteReport({ ...full(), bundles: Array(SITE_REPORT_MAX_BUNDLES + 1).fill(b) })).toBeNull();
  });

  it('rejects a bundle of an unknown type', () => {
    expect(parseSiteReport({ ...full(), bundles: [{ id: 'p', version: '1', type: 'theme', status: 'x' }] })).toBeNull();
  });

  it('rejects a negative pendingPush', () => {
    const r = full();
    expect(parseSiteReport({ ...r, sync: { ...r.sync, pendingPush: -1 } })).toBeNull();
  });

  it('rejects a lastError over 2000 chars', () => {
    const r = full();
    const pull = { lastSuccessAt: null, lastErrorAt: null, lastError: 'x'.repeat(2001), lastAttemptAt: null };
    expect(parseSiteReport({ ...r, sync: { ...r.sync, pull } })).toBeNull();
    pull.lastError = 'x'.repeat(2000);
    expect(parseSiteReport({ ...r, sync: { ...r.sync, pull } })).not.toBeNull();
  });

  it('rejects an id over 200 chars', () => {
    expect(parseSiteReport({ ...full(), bundles: [{ id: 'p'.repeat(201), version: '1', type: 'plugin', status: 'x' }] })).toBeNull();
  });

  it('rejects a reportedAt that is not a date', () => {
    expect(parseSiteReport({ ...full(), reportedAt: 'yesterday' })).toBeNull();
  });

  it('rejects timestamps that Date.parse accepts but are not ISO 8601 with a zone', () => {
    for (const bad of ['0', '11/30/2026', '2026-11-30', '2026-11-30T10:00:00', '2026-11-30 10:00:00Z']) {
      expect(parseSiteReport({ ...full(), reportedAt: bad }), bad).toBeNull();
    }
  });

  it('rejects impossible calendar dates and times', () => {
    for (const bad of ['2026-02-30T12:00:00Z', '2026-13-01T00:00:00Z', '2026-11-31T00:00:00Z', '2026-11-30T24:00:00Z', '2026-11-30T10:60:00Z']) {
      expect(parseSiteReport({ ...full(), reportedAt: bad }), bad).toBeNull();
    }
  });

  it('checks every timestamp field, not only reportedAt', () => {
    const r = full();
    expect(parseSiteReport({ ...r, sync: { ...r.sync, oldestPendingAt: '2026-02-30T00:00:00Z' } })).toBeNull();
    const push = { lastSuccessAt: '11/30/2026', lastErrorAt: null, lastError: null, lastAttemptAt: null };
    expect(parseSiteReport({ ...r, sync: { ...r.sync, push } })).toBeNull();
  });

  it('accepts ISO timestamps with Z, an offset, and fractional seconds', () => {
    for (const ok of ['2026-11-30T10:00:00Z', '2026-11-30T10:00:00.123Z', '2026-11-30T13:00:00+03:00', '2024-02-29T00:00:00-05:30']) {
      expect(parseSiteReport({ ...full(), reportedAt: ok })?.reportedAt, ok).toBe(ok);
    }
  });

  it('reads lastAttemptAt, and takes a missing one as null', () => {
    const r = full();
    const push = { lastSuccessAt: null, lastErrorAt: null, lastError: null, lastAttemptAt: '2026-11-30T10:00:00Z' };
    expect(parseSiteReport({ ...r, sync: { ...r.sync, push } })?.sync.push?.lastAttemptAt).toBe('2026-11-30T10:00:00Z');
    expect(parseSiteReport(r)?.sync.push?.lastAttemptAt).toBeNull();
    expect(parseSiteReport({ ...r, sync: { ...r.sync, push: { ...push, lastAttemptAt: 'soon' } } })).toBeNull();
  });

  it('drops unknown keys', () => {
    const r = full();
    const parsed = parseSiteReport({ ...r, foo: 1, sync: { ...r.sync, bar: 2 }, bundles: [{ ...r.bundles[0], baz: 3 }] });
    expect(parsed).not.toBeNull();
    expect(parsed).not.toHaveProperty('foo');
    expect(parsed!.sync).not.toHaveProperty('bar');
    expect(parsed!.bundles[0]).not.toHaveProperty('baz');
  });

  it('accepts null push, pull, oldestPendingAt and diskFreeBytes', () => {
    const r = full();
    const parsed = parseSiteReport({
      ...r,
      diskFreeBytes: null,
      sync: { ...r.sync, push: null, pull: null, oldestPendingAt: null },
    });
    expect(parsed).not.toBeNull();
    expect(parsed!.sync.push).toBeNull();
    expect(parsed!.diskFreeBytes).toBeNull();
  });
});
