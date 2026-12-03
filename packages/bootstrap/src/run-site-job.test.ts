import { describe, it, expect, vi } from 'vitest';
import { makeMigratedDb } from '@openldr/db/testing';
import { createReceivedJobStore } from '@openldr/db';
import { approveSiteJob, declineSiteJob, recoverInterruptedJobs, findDirectoryAccount, DirectorySearchIncompleteError, StaleJobError, JobNotAllowedError, JobBusyError, type JobDeps } from './run-site-job';
import { parseJobResult } from '@openldr/sync';

const ADD = '11111111-1111-4111-8111-111111111111';
const DIS = '22222222-2222-4222-8222-222222222222';
const RES = '33333333-3333-4333-8333-333333333333';
const base = { name: null, email: null, requestedBy: 'it-user', requestedAt: '2026-11-30T12:00:00.000Z' };
const jobs = [
  { id: ADD, kind: 'add_user', username: 'ana', role: 'lab-technician', ...base, name: 'Ana M' },
  { id: DIS, kind: 'disable_user', username: 'ben', role: null, ...base },
  { id: RES, kind: 'reset_password', username: 'cy', role: null, ...base },
];
const NOW = new Date('2026-11-30T13:00:00.000Z');
const ADMIN = { id: 'u-admin', name: 'site-admin', capabilities: ['central.approve', 'users.manage', 'users.reset_password'] as string[] | 'all' };

async function setup(over: Partial<JobDeps> = {}) {
  const db = await makeMigratedDb();
  const store = createReceivedJobStore(db as never);
  await store.receive(jobs);
  const accounts = new Map<string, { subject: string | null; localId: string | null }>([
    ['ben', { subject: 'sub-ben', localId: 'loc-ben' }],
    ['cy', { subject: 'sub-cy', localId: null }], // a Keycloak user with no local row yet
  ]);
  const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() };
  const deps: JobDeps = {
    store,
    roleExists: vi.fn(async (slug: string) => slug === 'lab-technician'),
    findAccount: vi.fn(async (u: string) => accounts.get(u) ?? null),
    createAccount: vi.fn(async () => undefined),
    disableAccount: vi.fn(async () => undefined),
    resetPassword: vi.fn(async () => undefined),
    signOut: vi.fn(async () => undefined),
    newPassword: () => 'Pass2wordFirst99',
    seal: (p: string) => `sealed(${p})`,
    audit: vi.fn(async () => undefined),
    exclusive: (work) => work(),
    logger: logger as never,
    now: () => NOW,
    ...over,
  };
  return { deps, store, logger };
}

describe('approveSiteJob', () => {
  it('add_user: makes the account with the role and a temporary password, shown once, kept sealed until sent', async () => {
    const { deps, store } = await setup();
    const out = await approveSiteJob(deps, ADD, ADMIN);
    expect(deps.createAccount).toHaveBeenCalledWith({ username: 'ana', name: 'Ana M', email: null, role: 'lab-technician', password: 'Pass2wordFirst99' }, expect.objectContaining({ actorName: 'site-admin' }));
    expect(out.temporaryPassword).toBe('Pass2wordFirst99');
    expect(out.result).toMatchObject({ jobId: ADD, outcome: 'done', by: 'site-admin', temporaryPassword: null });
    const row = await store.get(ADD);
    expect(row).toMatchObject({ state: 'done' });
    expect(JSON.stringify(row)).not.toContain('Pass2word');
    expect((await store.outbound())[0]!.secret).toBe('sealed(Pass2wordFirst99)');
  });

  it('disable_user and reset_password find the account, including one only in the identity provider', async () => {
    const { deps } = await setup();
    await approveSiteJob(deps, DIS, ADMIN);
    expect(deps.disableAccount).toHaveBeenCalledWith({ subject: 'sub-ben', localId: 'loc-ben' }, expect.anything());
    const reset = await approveSiteJob(deps, RES, ADMIN);
    expect(deps.resetPassword).toHaveBeenCalledWith({ subject: 'sub-cy', localId: null }, 'Pass2wordFirst99', expect.anything());
    expect(deps.signOut).toHaveBeenCalledWith({ subject: 'sub-cy', localId: null });
    expect(reset.result.outcome).toBe('done');
  });

  it('a missing role, a taken username, or an unknown user fails the job with that reason and changes nothing', async () => {
    const { deps, store } = await setup({ roleExists: vi.fn(async () => false) });
    expect((await approveSiteJob(deps, ADD, ADMIN)).result).toMatchObject({ outcome: 'failed', error: 'there is no role lab-technician at this site' });
    expect(deps.createAccount).not.toHaveBeenCalled();
    const taken = await setup({ findAccount: vi.fn(async () => ({ subject: 'x', localId: 'x' })) });
    expect((await approveSiteJob(taken.deps, ADD, ADMIN)).result).toMatchObject({ outcome: 'failed', error: 'a user named ana already exists at this site' });
    const unknown = await setup({ findAccount: vi.fn(async () => null) });
    expect((await approveSiteJob(unknown.deps, DIS, ADMIN)).result).toMatchObject({ outcome: 'failed', error: 'there is no user named ben at this site' });
    expect(unknown.deps.disableAccount).not.toHaveBeenCalled();
    expect((await store.get(ADD))!.state).toBe('failed');
  });

  it('an approver without the user permissions is refused and the job keeps waiting', async () => {
    const { deps, store } = await setup();
    await expect(approveSiteJob(deps, ADD, { ...ADMIN, capabilities: ['central.approve'] })).rejects.toBeInstanceOf(JobNotAllowedError);
    await expect(approveSiteJob(deps, RES, { ...ADMIN, capabilities: ['central.approve', 'users.manage'] })).rejects.toBeInstanceOf(JobNotAllowedError);
    expect((await store.get(ADD))!.state).toBe('waiting');
    expect((await store.get(RES))!.state).toBe('waiting');
    // The local operator at the CLI may do anything.
    expect((await approveSiteJob(deps, RES, { ...ADMIN, capabilities: 'all' })).result.outcome).toBe('done');
  });

  it('a job not waiting is stale; another apply holding the lock is busy', async () => {
    const { deps } = await setup();
    await approveSiteJob(deps, ADD, ADMIN);
    await expect(approveSiteJob(deps, ADD, ADMIN)).rejects.toBeInstanceOf(StaleJobError);
    const busy = await setup({ exclusive: async () => { throw new JobBusyError(); } });
    await expect(approveSiteJob(busy.deps, ADD, ADMIN)).rejects.toBeInstanceOf(JobBusyError);
    expect((await busy.store.get(ADD))!.state).toBe('waiting');
  });

  it('a reset whose sign-out fails is done, keeps its password, says so in a note, and is never run again', async () => {
    const { deps, store } = await setup({ signOut: vi.fn(async () => { throw new Error('provider unreachable'); }) });
    const out = await approveSiteJob(deps, RES, ADMIN);
    expect(out.result).toMatchObject({ outcome: 'done', note: 'the password was reset, but signing the user out failed: provider unreachable' });
    expect(out.temporaryPassword).toBe('Pass2wordFirst99');
    await expect(approveSiteJob(deps, RES, ADMIN)).rejects.toBeInstanceOf(StaleJobError);
    expect(deps.resetPassword).toHaveBeenCalledTimes(1);
    expect((await store.get(RES))!.state).toBe('done');
  });

  it('a provider error never carries the password into the result, the audit or a log', async () => {
    const { deps, logger } = await setup({ createAccount: vi.fn(async () => { throw new Error('provider refused password Pass2wordFirst99: too weak'); }) });
    const out = await approveSiteJob(deps, ADD, ADMIN);
    expect(out.result.outcome).toBe('failed');
    expect(out.temporaryPassword).toBeNull();
    expect(JSON.stringify([out, (deps.audit as ReturnType<typeof vi.fn>).mock.calls, logger.warn.mock.calls, logger.error.mock.calls])).not.toContain('Pass2word');
  });
});

// Codex #673.
describe('approveSiteJob, provider failures', () => {
  it('a reset the provider refuses never carries the candidate password anywhere', async () => {
    const { deps, store, logger } = await setup({ resetPassword: vi.fn(async () => { throw new Error('policy: Pass2wordFirst99 is too weak'); }) });
    const out = await approveSiteJob(deps, RES, ADMIN);
    expect(out.result.outcome).toBe('failed');
    expect(out.temporaryPassword).toBeNull();
    expect(JSON.stringify([out, await store.get(RES), await store.outbound(), (deps.audit as ReturnType<typeof vi.fn>).mock.calls, logger.warn.mock.calls])).not.toContain('Pass2word');
  });

  it('a multi-line, over-long provider message still makes a result the site can send', async () => {
    const long = `line one\nline two\u202e ${'x'.repeat(3000)}`;
    const failed = await setup({ createAccount: vi.fn(async () => { throw new Error(long); }) });
    const a = await approveSiteJob(failed.deps, ADD, ADMIN);
    expect(parseJobResult(a.result)).not.toBeNull();
    const partial = await setup({ signOut: vi.fn(async () => { throw new Error(long); }) });
    const b = await approveSiteJob(partial.deps, RES, ADMIN);
    expect(b.result.outcome).toBe('done');
    expect(parseJobResult(b.result)).not.toBeNull();
    expect(b.result.note!.length).toBeLessThanOrEqual(2000);
  });

  it('a password that cannot be sealed changes nothing and fails the job', async () => {
    const { deps, store } = await setup({ seal: () => { throw new Error('key not loaded'); } });
    const out = await approveSiteJob(deps, RES, ADMIN);
    expect(out.result.outcome).toBe('failed');
    expect(deps.resetPassword).not.toHaveBeenCalled();
    expect((await store.get(RES))!.state).toBe('failed');
    const add = await setup({ seal: () => { throw new Error('key not loaded'); } });
    await approveSiteJob(add.deps, ADD, ADMIN);
    expect(add.deps.createAccount).not.toHaveBeenCalled();
  });
});

describe('findDirectoryAccount', () => {
  it('pages past partial matches to an exact one, and stops when the directory runs out', async () => {
    // Page one is 100 partial matches; the real user is the last row of page two.
    const page = (first: number, max: number) => Array.from({ length: max }, (_, i) => ({ id: `id-${first + i}`, username: `ana${first + i}` }));
    const list = vi.fn(async ({ first = 0, max = 100 }: { first?: number; max?: number }) => {
      const rows = page(first, max);
      return first === 100 ? [...rows.slice(0, 99), { id: 'id-real', username: 'ana' }] : rows;
    });
    expect(await findDirectoryAccount(list as never, 'ana')).toEqual({ subject: 'id-real', localId: null });
    expect(list.mock.calls.length).toBe(2);
    const none = vi.fn(async () => [{ id: 'x', username: 'anabel' }]);
    expect(await findDirectoryAccount(none as never, 'ana')).toBeNull();
  });

  // Codex #684: 50 full pages with no match does not prove there is no such user.
  it('says the search is incomplete when it stops at the cap with pages still full', async () => {
    const full = vi.fn(async ({ first = 0 }: { first?: number }) => Array.from({ length: 100 }, (_, i) => ({ id: `id-${first + i}`, username: `ana${first + i}` })));
    await expect(findDirectoryAccount(full as never, 'ana')).rejects.toBeInstanceOf(DirectorySearchIncompleteError);
    expect(full.mock.calls.length).toBe(50);
  });

  it('an add whose user search cannot finish fails and creates no account', async () => {
    const { deps } = await setup({ findAccount: vi.fn(async () => { throw new DirectorySearchIncompleteError('ana'); }) });
    const out = await approveSiteJob(deps, ADD, ADMIN);
    expect(out.result).toMatchObject({ outcome: 'failed' });
    expect(out.result.error).toContain('could not finish');
    expect(deps.createAccount).not.toHaveBeenCalled();
  });
});

describe('declineSiteJob and recovery', () => {
  it('declines a waiting job only', async () => {
    const { deps, store } = await setup();
    expect((await declineSiteJob(deps, DIS, ADMIN)).outcome).toBe('declined');
    expect((await store.get(DIS))!.state).toBe('declined');
    await expect(declineSiteJob(deps, DIS, ADMIN)).rejects.toBeInstanceOf(StaleJobError);
  });

  it('a job left running by a restart becomes failed with its own id, under the lock; busy leaves it', async () => {
    const { store } = await setup();
    await store.start(DIS);
    expect(await recoverInterruptedJobs(store, NOW, async () => { throw new JobBusyError(); })).toBe(0);
    expect((await store.get(DIS))!.state).toBe('running');
    expect(await recoverInterruptedJobs(store, NOW, (w) => w())).toBe(1);
    const row = await store.get(DIS);
    expect(row).toMatchObject({ state: 'failed' });
    expect(row!.result).toMatchObject({ jobId: DIS, outcome: 'failed' });
  });
});

// A decision's result goes to central at once, from Studio or the CLI (Codex #840): the shared
// functions announce it, and the site server's plan worker sends results first.
describe('a job decision announces itself', () => {
  it('approve and decline call decided once each, a refused decision does not', async () => {
    const decided = vi.fn(async () => undefined);
    const { deps } = await setup({ decided });
    await approveSiteJob(deps, ADD, ADMIN);
    expect(decided).toHaveBeenCalledTimes(1);
    await declineSiteJob(deps, DIS, { id: 'u-admin', name: 'site-admin' });
    expect(decided).toHaveBeenCalledTimes(2);
    await expect(declineSiteJob(deps, DIS, { id: 'u-admin', name: 'site-admin' })).rejects.toBeInstanceOf(StaleJobError);
    await expect(approveSiteJob(deps, ADD, ADMIN)).rejects.toBeInstanceOf(StaleJobError);
    expect(decided).toHaveBeenCalledTimes(2);
  });

  it('a failed job still announces its result', async () => {
    const decided = vi.fn(async () => undefined);
    const { deps } = await setup({ decided, roleExists: vi.fn(async () => false) });
    expect((await approveSiteJob(deps, ADD, ADMIN)).result.outcome).toBe('failed');
    expect(decided).toHaveBeenCalledTimes(1);
  });

  it('an announcement that fails does not fail the decision', async () => {
    const { deps } = await setup({ decided: vi.fn(async () => { throw new Error('no database'); }) });
    expect((await approveSiteJob(deps, ADD, ADMIN)).result.outcome).toBe('done');
    expect((await declineSiteJob(deps, DIS, { id: 'u-admin', name: 'site-admin' })).outcome).toBe('declined');
  });
});
