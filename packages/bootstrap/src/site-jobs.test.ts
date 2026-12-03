import { describe, it, expect, vi } from 'vitest';
import { makeMigratedDb } from '@openldr/db/testing';
import { createSiteJobStore } from '@openldr/db';
import {
  addSiteJob, listSiteJobs, serveJobs, takeJobResult, revealJobPassword, sweepJobSecrets,
  InvalidJobError, TooManyJobsError, PasswordGoneError, NotYourPasswordError, JobNotFoundError,
} from './site-jobs';
import { SiteNotFoundError } from './enrollment';
import { createSiteSignal } from './site-signal';

const IT = { key: 'user:u-it', id: 'u-it', name: 'it-user', audit: { actorType: 'user' as const, actorId: 'u-it', actorName: 'it-user' } };
const OTHER = { key: 'user:u-other', id: 'u-other', name: 'it-user', audit: { actorType: 'user' as const, actorId: 'u-other', actorName: 'it-user' } };
const LOCAL_CLI = { key: 'cli:it-user', id: null, name: 'it-user', audit: { actorType: 'cli' as const, actorId: null, actorName: 'it-user' } };
const T0 = new Date('2026-11-30T12:00:00.000Z');

async function setup(sites: Record<string, 'active' | 'revoked'> = { 'lab-a': 'active', 'lab-b': 'active', 'lab-old': 'revoked' }) {
  const db = await makeMigratedDb();
  // The store checks the site again under its lock, so the database holds the same sites.
  for (const [siteId, status] of Object.entries(sites)) {
    await (db as never as { insertInto: (t: string) => { values: (v: unknown) => { execute: () => Promise<unknown> } } })
      .insertInto('sync_sites').values({ site_id: siteId, client_id: `sync-${siteId}`, status }).execute();
  }
  const audit = vi.fn(async () => undefined);
  const logged: unknown[] = [];
  const log = (...a: unknown[]) => { logged.push(a); };
  const siteSignal = createSiteSignal();
  const ctx = {
    logger: { warn: log, error: log, info: log, debug: log },
    siteSignal,
    internalDb: db,
    audit: { record: audit },
    syncSites: { get: async (id: string) => (sites[id] ? { siteId: id, status: sites[id] } : undefined) },
    siteJobs: createSiteJobStore(db as never),
    encryptSecret: (p: string) => `sealed(${p})`,
    decryptSecret: (b: string) => b.replace(/^sealed\(/, '').replace(/\)$/, ''),
  };
  return { ctx: ctx as never, audit, logged, db, siteSignal };
}
const everything = (audit: ReturnType<typeof vi.fn>, logged: unknown[]) => JSON.stringify([audit.mock.calls, logged]);
const done = (jobId: string, temporaryPassword: string | null, at = '2026-11-30T12:05:00.000Z') =>
  ({ jobId, outcome: 'done', by: 'site-admin', at, error: null, temporaryPassword });

describe('addSiteJob', () => {
  it("wakes the site's waiting call", async () => {
    const { ctx, siteSignal } = await setup();
    const woke = siteSignal.wait('lab-a', 50_000);
    await addSiteJob(ctx, 'lab-a', { kind: 'disable_user', username: 'ana' }, IT, T0);
    await expect(woke).resolves.toBe(true);
  });

  it('a refused job wakes nothing', async () => {
    const { ctx, siteSignal } = await setup();
    for (let i = 0; i < 50; i++) await addSiteJob(ctx, 'lab-a', { kind: 'disable_user', username: `u${i}` }, IT, T0);
    // The 50 accepted jobs leave one remembered wake; use it up so only the refused job is tested.
    await expect(siteSignal.wait('lab-a', 50_000)).resolves.toBe(true);
    let woke: boolean | undefined;
    void siteSignal.wait('lab-a', 50_000).then((v) => { woke = v; });
    await expect(addSiteJob(ctx, 'lab-a', { kind: 'disable_user', username: 'u50' }, IT, T0)).rejects.toBeInstanceOf(TooManyJobsError);
    await Promise.resolve();
    expect(woke).toBeUndefined();
    siteSignal.closeAll();
  });

  it('adds a job for an active site, audits it, and serves it to that site only', async () => {
    const { ctx, audit } = await setup();
    const job = await addSiteJob(ctx, 'lab-a', { kind: 'add_user', username: 'ana', role: 'lab-technician', name: 'Ana' }, IT, T0);
    expect(job).toMatchObject({ kind: 'add_user', username: 'ana', role: 'lab-technician', requestedBy: 'it-user', requestedAt: T0.toISOString() });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'central.job.add', entityType: 'sync_site', entityId: 'lab-a' }));
    expect((await serveJobs(ctx, 'lab-a')).map((j) => j.id)).toEqual([job.id]);
    expect(await serveJobs(ctx, 'lab-b')).toEqual([]);
  });

  it('refuses a revoked or unknown site, a bad job, and the 51st open job', async () => {
    const { ctx } = await setup();
    await expect(addSiteJob(ctx, 'lab-old', { kind: 'disable_user', username: 'ana' }, IT, T0)).rejects.toBeInstanceOf(SiteNotFoundError);
    await expect(addSiteJob(ctx, 'nope', { kind: 'disable_user', username: 'ana' }, IT, T0)).rejects.toBeInstanceOf(SiteNotFoundError);
    await expect(addSiteJob(ctx, 'lab-a', { kind: 'add_user', username: 'ana' }, IT, T0)).rejects.toBeInstanceOf(InvalidJobError);
    await expect(addSiteJob(ctx, 'lab-a', { kind: 'drop_table', username: 'ana' }, IT, T0)).rejects.toBeInstanceOf(InvalidJobError);
    for (let i = 0; i < 50; i++) await addSiteJob(ctx, 'lab-a', { kind: 'disable_user', username: `u${i}` }, IT, T0);
    await expect(addSiteJob(ctx, 'lab-a', { kind: 'disable_user', username: 'u50' }, IT, T0)).rejects.toBeInstanceOf(TooManyJobsError);
  });
});

describe('takeJobResult', () => {
  it('stores the first result, keeps the password sealed for 7 days, and answers already to a repeat', async () => {
    const { ctx, audit, logged } = await setup();
    const job = await addSiteJob(ctx, 'lab-a', { kind: 'reset_password', username: 'ana' }, IT, T0);
    expect(await takeJobResult(ctx, 'lab-a', done(job.id, 'Pass2wordFirst99'), T0)).toBe('stored');
    expect(await takeJobResult(ctx, 'lab-a', done(job.id, 'Pass2wordSecond9'), T0)).toBe('already');
    const view = (await listSiteJobs(ctx, 'lab-a', { offset: 0, limit: 10 }, T0)).rows[0]!;
    expect(view).toMatchObject({ state: 'done', passwordWaiting: true, passwordFor: 'it-user' });
    expect(JSON.stringify(view)).not.toContain('Pass2word');
    expect(everything(audit, logged)).not.toContain('Pass2word');
    expect(await revealJobPassword(ctx, 'lab-a', job.id, IT, T0)).toBe('Pass2wordFirst99');
  });

  it('refuses a result for another site, one with a password for a disable, and done without one for a reset', async () => {
    const { ctx } = await setup();
    const reset = await addSiteJob(ctx, 'lab-a', { kind: 'reset_password', username: 'ana' }, IT, T0);
    const disable = await addSiteJob(ctx, 'lab-a', { kind: 'disable_user', username: 'ben' }, IT, T0);
    expect(await takeJobResult(ctx, 'lab-b', done(reset.id, 'Pass2wordFirst99'), T0)).toBe('invalid');
    expect(await takeJobResult(ctx, 'lab-a', done(disable.id, 'Pass2wordFirst99'), T0)).toBe('invalid');
    expect(await takeJobResult(ctx, 'lab-a', done(reset.id, null), T0)).toBe('invalid');
    expect(await takeJobResult(ctx, 'lab-a', { nope: 1 }, T0)).toBe('invalid');
    expect(await takeJobResult(ctx, 'lab-a', done(disable.id, null), T0)).toBe('stored');
  });
});

describe('revealJobPassword', () => {
  it('only the requester, once; another user gets 403 and does not use it up', async () => {
    const { ctx, audit } = await setup();
    const job = await addSiteJob(ctx, 'lab-a', { kind: 'add_user', username: 'ana', role: 'tech' }, IT, T0);
    await takeJobResult(ctx, 'lab-a', done(job.id, 'Pass2wordFirst99'), T0);
    await expect(revealJobPassword(ctx, 'lab-a', job.id, OTHER, T0)).rejects.toBeInstanceOf(NotYourPasswordError);
    // Same display name, but a local CLI identity is not the served user who asked.
    await expect(revealJobPassword(ctx, 'lab-a', job.id, LOCAL_CLI, T0)).rejects.toBeInstanceOf(NotYourPasswordError);
    expect(await revealJobPassword(ctx, 'lab-a', job.id, IT, T0)).toBe('Pass2wordFirst99');
    await expect(revealJobPassword(ctx, 'lab-a', job.id, IT, T0)).rejects.toBeInstanceOf(PasswordGoneError);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'central.job.password_shown' }));
    await expect(revealJobPassword(ctx, 'lab-a', '00000000-0000-4000-8000-000000000000', IT, T0)).rejects.toBeInstanceOf(JobNotFoundError);
  });

  it('after 7 days it is gone, whether or not a sweep has run', async () => {
    const { ctx } = await setup();
    const a = await addSiteJob(ctx, 'lab-a', { kind: 'reset_password', username: 'ana' }, IT, T0);
    const b = await addSiteJob(ctx, 'lab-a', { kind: 'reset_password', username: 'ben' }, IT, T0);
    await takeJobResult(ctx, 'lab-a', done(a.id, 'Pass2wordFirst99'), T0);
    await takeJobResult(ctx, 'lab-a', done(b.id, 'Pass2wordSecond9'), T0);
    const later = new Date(T0.getTime() + 7 * 86_400_000 + 1000);
    await expect(revealJobPassword(ctx, 'lab-a', a.id, IT, later)).rejects.toBeInstanceOf(PasswordGoneError);
    expect(await sweepJobSecrets(ctx, later)).toBe(2);
    expect((await listSiteJobs(ctx, 'lab-a', { offset: 0, limit: 10 }, later)).rows.every((r) => !r.passwordWaiting)).toBe(true);
  });

  it('a failed decrypt keeps the password and records nothing; the next try shows it', async () => {
    const { ctx, audit } = await setup();
    const job = await addSiteJob(ctx, 'lab-a', { kind: 'reset_password', username: 'ana' }, IT, T0);
    await takeJobResult(ctx, 'lab-a', done(job.id, 'Pass2wordFirst99'), T0);
    const c = ctx as unknown as { decryptSecret: (b: string) => string };
    const real = c.decryptSecret;
    c.decryptSecret = () => { throw new Error('key not loaded'); };
    await expect(revealJobPassword(ctx, 'lab-a', job.id, IT, T0)).rejects.toThrow('key not loaded');
    expect(audit.mock.calls.some((call) => JSON.stringify(call).includes('password_shown'))).toBe(false);
    c.decryptSecret = real;
    expect(await revealJobPassword(ctx, 'lab-a', job.id, IT, T0)).toBe('Pass2wordFirst99');
  });

  it('the result audit leaves out the site\'s error text', async () => {
    const { ctx, audit } = await setup();
    const job = await addSiteJob(ctx, 'lab-a', { kind: 'disable_user', username: 'ana' }, IT, T0);
    await takeJobResult(ctx, 'lab-a', { jobId: job.id, outcome: 'failed', by: 'site-admin', at: '2026-11-30T12:05:00.000Z', error: 'provider said: secret-ish text', temporaryPassword: null }, T0);
    expect(JSON.stringify(audit.mock.calls)).not.toContain('secret-ish');
  });

  it('a local CLI request is read by the same OS user from the CLI', async () => {
    const { ctx } = await setup();
    const job = await addSiteJob(ctx, 'lab-a', { kind: 'reset_password', username: 'ana' }, LOCAL_CLI, T0);
    await takeJobResult(ctx, 'lab-a', done(job.id, 'Pass2wordFirst99'), T0);
    await expect(revealJobPassword(ctx, 'lab-a', job.id, IT, T0)).rejects.toBeInstanceOf(NotYourPasswordError);
    expect(await revealJobPassword(ctx, 'lab-a', job.id, LOCAL_CLI, T0)).toBe('Pass2wordFirst99');
  });
});
