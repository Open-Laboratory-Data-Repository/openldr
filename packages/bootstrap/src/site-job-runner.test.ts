import { describe, it, expect, vi } from 'vitest';
import { makeMigratedDb } from '@openldr/db/testing';
import { createReceivedJobStore } from '@openldr/db';
import { createSiteJobRunner, readJobResultAnswer, type SiteJobRunnerDeps } from './site-job-runner';

const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const job = (id: string) => ({ id, kind: 'reset_password', username: 'ana', role: null, name: null, email: null, requestedBy: 'it', requestedAt: '2026-11-30T12:00:00.000Z' });
const AT = '2026-11-30T13:00:00.000Z';

async function setup(over: Partial<SiteJobRunnerDeps> = {}) {
  const db = await makeMigratedDb();
  const store = createReceivedJobStore(db as never);
  const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() };
  const deps: SiteJobRunnerDeps = {
    getToken: async () => 'tok',
    fetchJobs: vi.fn(async () => ({ jobs: [] as unknown[] })),
    sendResult: vi.fn(async () => 'stored' as const),
    store,
    unseal: (s: string) => s.replace(/^sealed\(/, '').replace(/\)$/, ''),
    onNewJobs: vi.fn(async () => undefined),
    logger: logger as never,
    ...over,
  };
  return { deps, store, logger };
}

describe('site job runner', () => {
  it('receives new jobs, tells the notice once per new job, and keeps a job central stops listing', async () => {
    const { deps, store } = await setup();
    (deps.fetchJobs as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ jobs: [job(ID1), job(ID2), { bad: 1 }] }).mockResolvedValueOnce({ jobs: [job(ID1)] }).mockResolvedValueOnce({ jobs: [] });
    const runner = createSiteJobRunner(deps);
    expect(await runner.runCycle()).toEqual({ outcome: 'drained', applied: 0 });
    expect(deps.onNewJobs).toHaveBeenCalledWith([ID1, ID2]);
    await runner.runCycle();
    await runner.runCycle();
    expect(deps.onNewJobs).toHaveBeenCalledTimes(1);
    expect((await store.list()).map((r) => r.id)).toEqual([ID1, ID2]);
  });

  it('re-sends a result with its unsealed password until central has it, then the site forgets the password', async () => {
    const send = vi.fn().mockRejectedValueOnce(Object.assign(new Error('central responded 503'), { status: 503 })).mockResolvedValueOnce('already');
    const { deps, store } = await setup({ sendResult: send });
    await store.receive([job(ID1)]);
    await store.start(ID1);
    await store.finish(ID1, 'done', { jobId: ID1, outcome: 'done', by: 'site-admin', at: AT, error: null, temporaryPassword: null }, AT, 'sealed(Pass2wordFirst99)');
    const runner = createSiteJobRunner(deps);
    await runner.runCycle();
    expect((await store.outbound()).length).toBe(1);
    await runner.runCycle();
    expect(send).toHaveBeenLastCalledWith({ jobId: ID1, outcome: 'done', by: 'site-admin', at: AT, error: null, temporaryPassword: 'Pass2wordFirst99', note: null }, 'tok');
    expect(await store.outbound()).toEqual([]);
    expect(await store.get(ID1)).toMatchObject({ resultSent: true });
  });

  it('a central without job routes (404) is logged once, quietly; any failure leaves the cycle drained', async () => {
    const gone = Object.assign(new Error('central responded 404'), { status: 404 });
    const { deps, logger } = await setup({ fetchJobs: vi.fn(async () => { throw gone; }) });
    const runner = createSiteJobRunner(deps);
    expect(await runner.runCycle()).toEqual({ outcome: 'drained', applied: 0 });
    await runner.runCycle();
    expect(logger.debug).toHaveBeenCalledTimes(1);
    expect(logger.warn).not.toHaveBeenCalled();
    const broken = await setup({ getToken: async () => { throw new Error('no token'); } });
    expect(await createSiteJobRunner(broken.deps).runCycle()).toEqual({ outcome: 'drained', applied: 0 });
  });

  it('never logs a password', async () => {
    const send = vi.fn(async () => { throw new Error('central responded 500'); });
    const { deps, store, logger } = await setup({ sendResult: send });
    await store.receive([job(ID1)]);
    await store.start(ID1);
    await store.finish(ID1, 'done', { jobId: ID1, outcome: 'done', by: 'site-admin', at: AT, error: null, temporaryPassword: null }, AT, 'sealed(Pass2wordFirst99)');
    await createSiteJobRunner(deps).runCycle();
    expect(JSON.stringify([logger.warn.mock.calls, logger.debug.mock.calls, logger.error.mock.calls])).not.toContain('Pass2word');
  });

  it('one result that cannot be sent does not hold back the others', async () => {
    const ID3 = '33333333-3333-4333-8333-333333333333';
    const send = vi.fn(async (r: { jobId: string }) => { if (r.jobId === ID1) throw Object.assign(new Error('central responded 400'), { status: 400 }); return 'stored' as const; });
    const { deps, store, logger } = await setup({ sendResult: send as never });
    await store.receive([job(ID1), job(ID3)]);
    for (const id of [ID1, ID3]) {
      await store.start(id);
      await store.finish(id, 'done', { jobId: id, outcome: 'done', by: 'site-admin', at: AT, error: null, temporaryPassword: null }, AT, 'sealed(Pass2wordFirst99)');
    }
    await createSiteJobRunner(deps).runCycle();
    expect((await store.outbound()).map((o) => o.row.id)).toEqual([ID1]);
    expect(await store.get(ID3)).toMatchObject({ resultSent: true });
    expect(JSON.stringify(logger.warn.mock.calls)).toContain(ID1);
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('Pass2word');
  });
});

describe('readJobResultAnswer', () => {
  it('only 204, or 200 with already: true, means central has the result', () => {
    expect(readJobResultAnswer(204, null)).toBe('stored');
    expect(readJobResultAnswer(200, { already: true })).toBe('already');
    for (const [status, body] of [[200, {}], [200, { already: 'yes' }], [202, null], [201, { ok: true }], [200, null]] as const) {
      expect(() => readJobResultAnswer(status, body), `${status} ${JSON.stringify(body)}`).toThrow();
    }
  });
});
