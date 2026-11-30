import { describe, it, expect } from 'vitest';
import { makeMigratedDb } from './migrations/internal/test-helpers';
import { createReceivedJobStore } from './received-job-store';

const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const job = (id: string) => ({ id, kind: 'reset_password', username: 'ana', role: null, name: null, email: null, requestedBy: 'it', requestedAt: '2026-11-30T12:00:00.000Z' });
const AT = '2026-11-30T13:00:00.000Z';

describe('received-job-store (site)', () => {
  it('receives new jobs as waiting and never resets one it has', async () => {
    const db = await makeMigratedDb();
    const s = createReceivedJobStore(db as never);
    expect(await s.receive([job(ID1), job(ID2)])).toEqual([ID1, ID2]);
    expect(await s.start(ID1)).toBe(true);
    expect(await s.receive([job(ID1)])).toEqual([]);
    // A job sent twice in one batch is new once.
    expect(await s.receive([job('33333333-3333-4333-8333-333333333333'), job('33333333-3333-4333-8333-333333333333')])).toEqual(['33333333-3333-4333-8333-333333333333']);
    expect((await s.get(ID1))!.state).toBe('running');
    expect((await s.list()).map((r) => r.id)).toEqual([ID1, ID2, '33333333-3333-4333-8333-333333333333']);
    await db.destroy();
  });

  it('start only from waiting; finish keeps the sealed secret until central has the result', async () => {
    const db = await makeMigratedDb();
    const s = createReceivedJobStore(db as never);
    await s.receive([job(ID1)]);
    expect(await s.finish(ID1, 'done', { outcome: 'done' }, AT, 'sealed')).toBe(false); // not running yet
    expect(await s.start(ID1)).toBe(true);
    expect(await s.start(ID1)).toBe(false);
    expect(await s.finish(ID1, 'done', { outcome: 'done' }, AT, 'sealed')).toBe(true);
    // Only the outbound read carries the sealed password; list and get never do.
    expect((await s.outbound()).map((o) => [o.row.id, o.secret])).toEqual([[ID1, 'sealed']]);
    expect('secret' in (await s.get(ID1))!).toBe(false);
    expect((await s.list()).some((r) => 'secret' in r)).toBe(false);
    await s.markSent(ID1, AT);
    expect(await s.outbound()).toEqual([]);
    expect(await s.get(ID1)).toMatchObject({ state: 'done', resultSent: true });
    await db.destroy();
  });

  it('declines only a waiting job; a running job at start becomes failed', async () => {
    const db = await makeMigratedDb();
    const s = createReceivedJobStore(db as never);
    await s.receive([job(ID1), job(ID2)]);
    expect(await s.finish(ID1, 'declined', { outcome: 'declined' }, AT, null)).toBe(true);
    expect(await s.finish(ID1, 'declined', { outcome: 'declined' }, AT, null)).toBe(false);
    await s.start(ID2);
    // Each interrupted job gets its own result, naming its own id.
    expect(await s.recoverInterrupted((id) => ({ jobId: id, outcome: 'failed' }), AT)).toBe(1);
    const r2 = await s.get(ID2);
    expect(r2!.state).toBe('failed');
    expect((r2!.result as { jobId: string }).jobId).toBe(ID2);
    expect(await s.recoverInterrupted((id) => ({ jobId: id, outcome: 'failed' }), AT)).toBe(0);
    await db.destroy();
  });
});
