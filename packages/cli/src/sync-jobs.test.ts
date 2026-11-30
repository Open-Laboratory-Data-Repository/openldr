import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockCtx = vi.hoisted(() => ({ close: vi.fn() }));
const mocks = vi.hoisted(() => ({
  addSiteJob: vi.fn(),
  listSiteJobs: vi.fn(),
  revealJobPassword: vi.fn(),
  served: { value: null as null | { caller: { id: string; username: string } } },
  userInfo: vi.fn(() => ({ username: 'os-fred' })),
}));
vi.mock('@openldr/config', () => ({ loadConfig: vi.fn(() => ({})) }));
vi.mock('@openldr/bootstrap', () => ({
  createAppContext: vi.fn(async () => mockCtx),
  addSiteJob: mocks.addSiteJob,
  listSiteJobs: mocks.listSiteJobs,
  revealJobPassword: mocks.revealJobPassword,
}));
vi.mock('./served', () => ({ servedHandoff: () => mocks.served.value }));
vi.mock('./cli-actor', () => ({ cliActor: () => ({ actorType: 'cli', actorId: null, actorName: 'shown-name' }) }));
vi.mock('node:os', () => ({ default: { userInfo: () => mocks.userInfo() }, userInfo: () => mocks.userInfo() }));

import { runSyncJobList, runSyncJobAdd, runSyncJobDisable, runSyncJobReset, runSyncJobPassword } from './sync-jobs';

const ID = '7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e';
const named = (name: string, message = name) => Object.assign(new Error(message), { name });
let out: ReturnType<typeof vi.fn>;
let err: ReturnType<typeof vi.fn>;
const stdout = () => out.mock.calls.map((c) => c[0]).join('');
const stderr = () => err.mock.calls.map((c) => c[0]).join('');
beforeEach(() => {
  vi.clearAllMocks();
  mocks.served.value = null;
  mocks.userInfo.mockImplementation(() => ({ username: 'os-fred' }));
  out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true) as never;
  err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true) as never;
});
afterEach(() => { out.mockRestore(); err.mockRestore(); });

describe('openldr sync job (central)', () => {
  it('add-user asks the site, as the OS user locally, never the --actor display name', async () => {
    mocks.addSiteJob.mockResolvedValue({ id: ID, kind: 'add_user', username: 'ana', role: 'tech' });
    await expect(runSyncJobAdd('lab-a', 'ana', { role: 'tech', name: 'Ana', json: false })).resolves.toBe(0);
    expect(mocks.addSiteJob).toHaveBeenCalledWith(mockCtx, 'lab-a', { kind: 'add_user', username: 'ana', role: 'tech', name: 'Ana', email: null },
      expect.objectContaining({ key: 'cli:os-fred', id: null, name: 'shown-name' }));
    expect(stdout()).toContain('it waits there for a site administrator');
  });

  it('served, the requester is the signed-in user', async () => {
    mocks.served.value = { caller: { id: 'u-9', username: 'it-user' } };
    mocks.addSiteJob.mockResolvedValue({ id: ID });
    await runSyncJobAdd('lab-a', 'ana', { role: 'tech', json: false });
    expect(mocks.addSiteJob).toHaveBeenCalledWith(mockCtx, 'lab-a', expect.anything(), expect.objectContaining({ key: 'user:u-9', id: 'u-9', name: 'it-user' }));
  });

  it('disable-user and reset-password refuse without --force', async () => {
    await expect(runSyncJobDisable('lab-a', 'ana', { force: false, json: false })).resolves.toBe(1);
    await expect(runSyncJobReset('lab-a', 'ana', { force: false, json: false })).resolves.toBe(1);
    expect(mocks.addSiteJob).not.toHaveBeenCalled();
    expect(stderr()).toContain('--force');
    mocks.addSiteJob.mockResolvedValue({ id: ID });
    await expect(runSyncJobReset('lab-a', 'ana', { force: true, json: false })).resolves.toBe(0);
    expect(mocks.addSiteJob).toHaveBeenCalledWith(mockCtx, 'lab-a', { kind: 'reset_password', username: 'ana' }, expect.anything());
  });

  it('list prints each job and who may read a waiting password; text from a site is escaped', async () => {
    mocks.listSiteJobs.mockResolvedValue({ total: 1, rows: [{ id: ID, kind: 'reset_password', username: 'a\u001bb', role: null, state: 'failed', requestedBy: 'it', requestedAt: '2026-11-30T12:00:00.000Z', result: { error: 'no user\nnamed x' }, passwordWaiting: false, passwordFor: null }] });
    await expect(runSyncJobList('lab-a', { json: false })).resolves.toBe(0);
    expect(stdout()).toContain('reset_password');
    expect(stdout()).not.toContain('\u001b');
    expect(stdout()).toContain('no user\\nnamed x');
  });

  it('password prints it once; 403 and gone are plain refusals', async () => {
    mocks.revealJobPassword.mockResolvedValueOnce('Pass2wordFirst99');
    await expect(runSyncJobPassword('lab-a', ID, { json: false })).resolves.toBe(0);
    expect(stdout()).toContain('Pass2wordFirst99');
    expect(stdout()).toContain('will not be shown again');
    mocks.revealJobPassword.mockRejectedValueOnce(named('NotYourPasswordError', 'only it-user, who asked, may read this password'));
    await expect(runSyncJobPassword('lab-a', ID, { json: false })).resolves.toBe(1);
    mocks.revealJobPassword.mockRejectedValueOnce(named('PasswordGoneError', 'this password was already shown, or more than 7 days have passed'));
    await expect(runSyncJobPassword('lab-a', ID, { json: false })).resolves.toBe(1);
    expect(stderr()).toContain('already shown');
    await expect(runSyncJobPassword('lab-a', 'not-a-uuid', { json: false })).resolves.toBe(1);
  });

  it('a bad job, an unknown site and too many jobs exit 1 with the reason', async () => {
    for (const e of [named('InvalidJobError', 'invalid job'), named('SiteNotFoundError', 'site not found: x'), named('TooManyJobsError', 'site lab-a already has 50 jobs waiting')]) {
      mocks.addSiteJob.mockRejectedValueOnce(e);
      await expect(runSyncJobAdd('lab-a', 'ana', { role: 'tech', json: false })).resolves.toBe(1);
    }
    expect(stderr()).toContain('50 jobs waiting');
  });

  // Codex #678.
  it('with no OS user it can tell, it refuses to ask a site or read a password, rather than share one key', async () => {
    for (const broken of [() => { throw new Error('no passwd entry'); }, () => ({ username: '' })]) {
      mocks.userInfo.mockImplementation(broken as never);
      await expect(runSyncJobAdd('lab-a', 'ana', { role: 'tech', json: false })).resolves.toBe(1);
      await expect(runSyncJobReset('lab-a', 'ana', { force: true, json: false })).resolves.toBe(1);
      await expect(runSyncJobPassword('lab-a', ID, { json: false })).resolves.toBe(1);
    }
    expect(mocks.addSiteJob).not.toHaveBeenCalled();
    expect(mocks.revealJobPassword).not.toHaveBeenCalled();
    expect(stderr()).toContain('cannot tell which OS user');
    // Served, the signed-in user is enough.
    mocks.served.value = { caller: { id: 'u-9', username: 'it-user' } };
    mocks.addSiteJob.mockResolvedValue({ id: ID });
    await expect(runSyncJobAdd('lab-a', 'ana', { role: 'tech', json: false })).resolves.toBe(0);
  });

  it('list pages with --offset and --limit, reaches job 101, and says how to see more', async () => {
    const row = (n: number) => ({ id: ID, kind: 'disable_user', username: `u${n}`, role: null, state: 'waiting', requestedBy: 'it', requestedAt: '2026-11-30T12:00:00.000Z', result: null, passwordWaiting: false, passwordFor: null });
    mocks.listSiteJobs.mockResolvedValueOnce({ total: 101, rows: Array.from({ length: 50 }, (_, i) => row(i + 1)) });
    await expect(runSyncJobList('lab-a', { json: false })).resolves.toBe(0);
    expect(mocks.listSiteJobs).toHaveBeenLastCalledWith(mockCtx, 'lab-a', { offset: 0, limit: 50 }, expect.any(Date), 'cli:os-fred');
    expect(stdout()).toContain('jobs 1 to 50 of 101; next: --offset 50');
    mocks.listSiteJobs.mockResolvedValueOnce({ total: 101, rows: [row(101)] });
    await expect(runSyncJobList('lab-a', { offset: '100', limit: '100', json: true })).resolves.toBe(0);
    expect(mocks.listSiteJobs).toHaveBeenLastCalledWith(mockCtx, 'lab-a', { offset: 100, limit: 100 }, expect.any(Date), 'cli:os-fred');
    const json = JSON.parse(out.mock.calls.at(-1)![0] as string);
    expect(json).toMatchObject({ total: 101, offset: 100, limit: 100 });
    expect(json.rows[0].username).toBe('u101');
    for (const bad of [{ limit: '0' }, { limit: '101' }, { offset: '-1' }, { offset: 'x' }]) {
      await expect(runSyncJobList('lab-a', { ...bad, json: false })).resolves.toBe(1);
    }
    expect(mocks.listSiteJobs).toHaveBeenCalledTimes(2);
  });

  it('list still works with no OS user it can tell; it just cannot mark a password as yours', async () => {
    mocks.userInfo.mockImplementation(() => { throw new Error('no passwd entry'); });
    mocks.listSiteJobs.mockResolvedValueOnce({ total: 0, rows: [] });
    await expect(runSyncJobList('lab-a', { json: false })).resolves.toBe(0);
    expect(mocks.listSiteJobs).toHaveBeenLastCalledWith(mockCtx, 'lab-a', { offset: 0, limit: 50 }, expect.any(Date), undefined);
  });
});
