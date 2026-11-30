import { describe, it, expect } from 'vitest';
import { makeMigratedDb } from './migrations/internal/test-helpers';
import { createSyncSiteReportStore } from './sync-site-report-store';

const report = (version: string) => ({ version, installKind: 'launcher', bundles: [{ id: 'p', version: '1.0.0' }] });

describe('sync-site-report-store', () => {
  it('put then get returns the report', async () => {
    const db = await makeMigratedDb();
    const store = createSyncSiteReportStore(db as never);
    await store.put('lab-a', report('0.1.15'));
    const row = await store.get('lab-a');
    expect(row?.siteId).toBe('lab-a');
    expect(row?.report).toEqual(report('0.1.15'));
    expect(row?.receivedAt).toBeInstanceOf(Date);
    await db.destroy();
  });

  it('a second put overwrites and moves receivedAt forward', async () => {
    const db = await makeMigratedDb();
    const store = createSyncSiteReportStore(db as never);
    await store.put('lab-a', report('0.1.14'));
    const first = (await store.get('lab-a'))!.receivedAt.getTime();
    await new Promise((r) => setTimeout(r, 10));
    await store.put('lab-a', report('0.1.15'));
    const row = (await store.get('lab-a'))!;
    expect(row.report).toEqual(report('0.1.15'));
    expect(row.receivedAt.getTime()).toBeGreaterThan(first);
    await db.destroy();
  });

  it('list returns one row per site', async () => {
    const db = await makeMigratedDb();
    const store = createSyncSiteReportStore(db as never);
    await store.put('lab-a', report('0.1.14'));
    await store.put('lab-b', report('0.1.15'));
    await store.put('lab-a', report('0.1.15'));
    const rows = await store.list();
    expect(rows.map((r) => r.siteId).sort()).toEqual(['lab-a', 'lab-b']);
    await db.destroy();
  });

  it('get of an unknown site is undefined', async () => {
    const db = await makeMigratedDb();
    const store = createSyncSiteReportStore(db as never);
    expect(await store.get('never-seen')).toBeUndefined();
    await db.destroy();
  });
});
