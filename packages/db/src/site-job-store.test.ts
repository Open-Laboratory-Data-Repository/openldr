import { describe, it, expect } from 'vitest';
import { makeMigratedDb } from './migrations/internal/test-helpers';
import { createSiteJobStore } from './site-job-store';

const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const job = (id: string, username = 'ana') => ({ id, kind: 'add_user', username, role: 'tech', name: null, email: null, requestedBy: 'it', requestedAt: '2026-11-30T12:00:00.000Z' });
const result = (id: string, outcome = 'done') => ({ jobId: id, outcome, by: 'site-admin', at: '2026-11-30T13:00:00.000Z', error: null, temporaryPassword: null });
const NOW = new Date('2026-11-30T14:00:00Z');
const it_ = { id: 'u-it', name: 'it', key: 'user:u-it' };

// addIfRoom checks the site under a lock, so each test enrols the sites it uses.
async function site(db: unknown, siteId: string, status: 'active' | 'revoked') {
  await (db as { insertInto: (t: string) => { values: (v: unknown) => { execute: () => Promise<unknown> } } })
    .insertInto('sync_sites').values({ site_id: siteId, client_id: `sync-${siteId}`, status }).execute();
}

describe('site-job-store (central)', () => {
  it('adds jobs, counts and lists the open ones oldest first, for that site only', async () => {
    const db = await makeMigratedDb();
    await site(db, 'lab-a', 'active');
    await site(db, 'lab-b', 'active');
    const s = createSiteJobStore(db as never);
    await s.addIfRoom('lab-a', job(ID1), it_, 50);
    await s.addIfRoom('lab-a', job(ID2, 'ben'), it_, 50);
    await s.addIfRoom('lab-b', job('33333333-3333-4333-8333-333333333333'), it_, 50);
    expect(await s.openCount('lab-a')).toBe(2);
    expect((await s.listOpen('lab-a')).map((j) => (j as { id: string }).id)).toEqual([ID1, ID2]);
    const page = await s.list('lab-a', { offset: 0, limit: 10 });
    expect(page.total).toBe(2);
    expect(page.rows[0]).toMatchObject({ siteId: 'lab-a', state: 'waiting', requestedById: 'u-it', requestedByName: 'it', requestedByKey: 'user:u-it', passwordWaiting: false });
    expect(page.rows.some((r) => 'secret' in r)).toBe(false);
    await db.destroy();
  });

  it('keeps the first result and answers already to a second; unknown for another site', async () => {
    const db = await makeMigratedDb();
    await site(db, 'lab-a', 'active');
    const s = createSiteJobStore(db as never);
    await s.addIfRoom('lab-a', job(ID1), it_, 50);
    expect(await s.putResult('lab-b', ID1, result(ID1), 'done', null, null)).toBe('unknown');
    expect(await s.putResult('lab-a', ID1, result(ID1), 'done', 'sealed-1', new Date('2026-12-07T13:00:00Z'))).toBe('stored');
    expect(await s.putResult('lab-a', ID1, result(ID1, 'failed'), 'failed', 'sealed-2', new Date('2026-12-07T13:00:00Z'))).toBe('already');
    const row = await s.get('lab-a', ID1);
    expect(row).toMatchObject({ state: 'done', passwordWaiting: true });
    expect((row!.result as { outcome: string }).outcome).toBe('done');
    expect(await s.openCount('lab-a')).toBe(0);
    expect(await s.takeSecret('lab-a', ID1, 'user:u-it', NOW)).toBe('sealed-1');
    await db.destroy();
  });

  it('gives a secret once, never to another site, and deletes expired ones', async () => {
    const db = await makeMigratedDb();
    await site(db, 'lab-a', 'active');
    const s = createSiteJobStore(db as never);
    await s.addIfRoom('lab-a', job(ID1), it_, 50);
    await s.addIfRoom('lab-a', job(ID2, 'ben'), it_, 50);
    await s.putResult('lab-a', ID1, result(ID1), 'done', 'sealed-1', new Date('2026-12-07T00:00:00Z'));
    await s.putResult('lab-a', ID2, result(ID2), 'done', 'sealed-2', new Date('2026-12-01T00:00:00Z'));
    expect(await s.takeSecret('lab-b', ID1, 'user:u-it', NOW)).toBeNull();
    // Another requester never consumes it.
    expect(await s.takeSecret('lab-a', ID1, 'user:someone-else', NOW)).toBeNull();
    expect(await s.takeSecret('lab-a', ID1, 'cli:it', NOW)).toBeNull();
    expect((await s.get('lab-a', ID1))!.passwordWaiting).toBe(true);
    expect(await s.takeSecret('lab-a', ID1, 'user:u-it', NOW)).toBe('sealed-1');
    expect(await s.takeSecret('lab-a', ID1, 'user:u-it', NOW)).toBeNull();
    expect((await s.get('lab-a', ID1))!.passwordWaiting).toBe(false);
    // Past its deadline it is refused even before any sweep runs.
    expect(await s.takeSecret('lab-a', ID2, 'user:u-it', new Date('2026-12-02T00:00:00Z'))).toBeNull();
    expect(await s.deleteExpiredSecrets(new Date('2026-12-02T00:00:00Z'))).toBe(1);
    await db.destroy();
  });

  it('refuses a job past the per-site limit, and one for a site that is gone or revoked', async () => {
    const db = await makeMigratedDb();
    await site(db, 'lab-a', 'active');
    await site(db, 'lab-old', 'revoked');
    const s = createSiteJobStore(db as never);
    expect(await s.addIfRoom('lab-a', job(ID1), it_, 1)).toBe('added');
    expect(await s.addIfRoom('lab-a', job(ID2, 'ben'), it_, 1)).toBe('full');
    expect(await s.addIfRoom('lab-old', job(ID2, 'ben'), it_, 1)).toBe('unavailable');
    expect(await s.addIfRoom('nope', job(ID2, 'ben'), it_, 1)).toBe('unavailable');
    expect(await s.openCount('lab-a')).toBe(1);
    await db.destroy();
  });
});
