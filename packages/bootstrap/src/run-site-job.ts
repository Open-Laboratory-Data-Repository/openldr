import { redact } from '@openldr/core';
import { resolveAuthCapabilities } from '@openldr/config';
import { ExclusiveBusy, runExclusive, type ReceivedJobStore } from '@openldr/db';
import type { Logger } from '@openldr/core';
import { parseSiteJob, type JobResult, type SiteJob } from '@openldr/sync';
import type { Kysely } from 'kysely';
import { setAccountStatus } from './account-status';
import { announceSiteDecision } from './site-change';
import { generateTemporaryPassword } from './local-accounts';
import { recordAuditEvent, type AuditActor } from './record-audit';
// Type-only: index.ts re-exports this module, so a value import of AppContext would make a cycle.
import type { AppContext } from './index';

// Central management slice 3, site side: a site administrator approves or declines one user job
// from central. Approval runs it through the same ports the Users page uses (the directory, the
// account status function, the password reset), so it works for local sign-in and for Keycloak.
// A new or reset password is made here, returned once to the approving admin, and kept sealed only
// until central acknowledges the result. It never reaches the result JSON, the audit or a log.

export interface JobApprover { id: string | null; name: string; capabilities: string[] | 'all'; auditActor?: AuditActor }
export type JobDecliner = Omit<JobApprover, 'capabilities'>;

/** An account at this site: its identity-provider subject, its local row, or both. */
export interface SiteAccount { subject: string | null; localId: string | null }

export class StaleJobError extends Error {
  constructor(public jobId: string) { super(`job ${jobId} is not waiting`); this.name = 'StaleJobError'; }
}
/** Another job is running right now (this process, a CLI command, or the server). */
export class JobBusyError extends Error { constructor() { super('another job from central is running'); this.name = 'JobBusyError'; } }
export class JobNotAllowedError extends Error {
  constructor(public needs: string) { super(`approving this job also needs the ${needs} permission`); this.name = 'JobNotAllowedError'; }
}

export interface JobDeps {
  store: ReceivedJobStore;
  roleExists(slug: string): Promise<boolean>;
  findAccount(username: string): Promise<SiteAccount | null>;
  createAccount(input: { username: string; name: string | null; email: string | null; role: string; password: string }, actor: AuditActor): Promise<void>;
  disableAccount(account: SiteAccount, actor: AuditActor): Promise<void>;
  resetPassword(account: SiteAccount, password: string, actor: AuditActor): Promise<void>;
  signOut(account: SiteAccount): Promise<void>;
  newPassword(): string;
  seal(password: string): string;
  audit(action: string, metadata: Record<string, unknown>, actor: AuditActor): Promise<void>;
  /** The job lock. Start-up recovery takes the same one. Throws JobBusyError when it is held. */
  exclusive<T>(work: () => Promise<T>): Promise<T>;
  logger: Logger;
  now(): Date;
  /** A decision was stored: send its result to central now (Codex #840). Must not throw. */
  decided?(): Promise<void>;
}

/** Tells the site's plan worker a result waits. A failure here never fails the decision: the result
 *  still goes at the next sync cycle. */
async function announce(deps: { decided?(): Promise<void> }): Promise<void> {
  try { await deps.decided?.(); } catch { /* sent at the next cycle instead */ }
}

const actorOf = (a: JobDecliner): AuditActor => a.auditActor ?? { actorType: 'user', actorId: a.id, actorName: a.name };
// Characters the result parser refuses (it travels to central): controls, separators, bidi.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g;
/** One line of text, at most `max` long, never empty: fit for a result field. */
const field = (s: string, max: number, empty = 'failed with no message'): string => {
  const one = s.replace(CONTROL, ' ').trim();
  return one.length === 0 ? empty : one.slice(0, max);
};
/** A provider's message for the site admin and central: redacted, never holding the candidate
 *  password, one line. The caller bounds the final text. */
const plain = (e: unknown, candidate: string | null): string => {
  let m = redact(e instanceof Error ? e.message : String(e));
  if (candidate) m = m.split(candidate).join('[password]');
  return m;
};

class Refused extends Error {}

/** The directory had more partial matches than the search reads, so it cannot say the user is
 *  absent. The job fails with this message; an add never goes ahead on it. */
export class DirectorySearchIncompleteError extends Error {
  constructor(username: string) {
    super(`could not finish searching the user directory for ${username}: more than 5000 users match it; ask an administrator to check by hand`);
    this.name = 'DirectorySearchIncompleteError';
  }
}

/** The permission a job also needs, beyond central.approve. */
const needs = (job: SiteJob): string => (job.kind === 'reset_password' ? 'users.reset_password' : 'users.manage');

/** Runs one waiting job for an approver. Throws StaleJobError, JobBusyError or JobNotAllowedError
 *  (the job keeps waiting). Any failure of the job itself becomes a failed result, never a throw. */
export async function approveSiteJob(deps: JobDeps, jobId: string, approver: JobApprover): Promise<{ result: JobResult; temporaryPassword: string | null }> {
  return deps.exclusive(async () => {
    const row = await deps.store.get(jobId);
    const job = row ? parseSiteJob(row.job) : null;
    if (!row || !job || row.state !== 'waiting') throw new StaleJobError(jobId);
    const need = needs(job);
    if (approver.capabilities !== 'all' && !approver.capabilities.includes(need)) throw new JobNotAllowedError(need);
    if (!(await deps.store.start(jobId))) throw new StaleJobError(jobId);

    const actor = actorOf(approver);
    // An add or a reset makes its password first and seals it before anything changes: a seal
    // that fails then changes no account, and the candidate is known to scrub provider text.
    const candidate = job.kind === 'disable_user' ? null : deps.newPassword();
    let sealed: string | null = null;
    let password: string | null = null;
    let note: string | null = null;
    let error: string | null = null;
    try {
      if (candidate !== null) sealed = deps.seal(candidate);
      if (job.kind === 'add_user') {
        if (!(await deps.roleExists(job.role!))) throw new Refused(`there is no role ${job.role} at this site`);
        if (await deps.findAccount(job.username)) throw new Refused(`a user named ${job.username} already exists at this site`);
        await deps.createAccount({ username: job.username, name: job.name, email: job.email, role: job.role!, password: candidate! }, actor);
        password = candidate;
      } else {
        const account = await deps.findAccount(job.username);
        if (!account) throw new Refused(`there is no user named ${job.username} at this site`);
        if (job.kind === 'disable_user') {
          await deps.disableAccount(account, actor);
        } else {
          await deps.resetPassword(account, candidate!, actor);
          password = candidate;
          // The password is set. A failed sign-out does not undo that: report it, never re-run.
          try {
            await deps.signOut(account);
          } catch (e) {
            note = field(`the password was reset, but signing the user out failed: ${plain(e, candidate)}`, 2000);
          }
        }
      }
    } catch (e) {
      // A failed add or reset made no password the user can use.
      error = field(e instanceof Refused ? e.message : plain(e, candidate), 2000);
      password = null;
      sealed = null;
      deps.logger.warn({ jobId, kind: job.kind, err: error }, 'site job failed');
    }

    const at = deps.now().toISOString();
    const by = field(approver.name, 200, 'unknown');
    const result: JobResult = error === null
      ? { jobId, outcome: 'done', by, at, error: null, temporaryPassword: null, note }
      : { jobId, outcome: 'failed', by, at, error, temporaryPassword: null, note: null };
    const stored = await deps.store.finish(jobId, result.outcome, result, at, password === null ? null : sealed);
    await deps.audit('central.job.approve', { jobId, kind: job.kind, username: job.username, outcome: result.outcome, requestedBy: job.requestedBy }, actor);
    if (!stored) throw new StaleJobError(jobId);
    await announce(deps);
    return { result, temporaryPassword: password };
  });
}

/** Declines one waiting job. Nothing changes at the site; central sees who declined. */
export async function declineSiteJob(deps: JobDeps, jobId: string, decliner: JobDecliner): Promise<JobResult> {
  const row = await deps.store.get(jobId);
  const job = row ? parseSiteJob(row.job) : null;
  if (!row || !job) throw new StaleJobError(jobId);
  const at = deps.now().toISOString();
  const result: JobResult = { jobId, outcome: 'declined', by: field(decliner.name, 200, 'unknown'), at, error: null, temporaryPassword: null, note: null };
  if (!(await deps.store.finish(jobId, 'declined', result, at, null))) throw new StaleJobError(jobId);
  await deps.audit('central.job.decline', { jobId, kind: job.kind, username: job.username, requestedBy: job.requestedBy }, actorOf(decliner));
  await announce(deps);
  return result;
}

/** A job left running by a stop becomes failed, under the job lock, so a job a CLI command is
 *  running right now is left alone. It is not run again: central can send a new one. */
export async function recoverInterruptedJobs(store: ReceivedJobStore, now: Date, exclusive: JobDeps['exclusive']): Promise<number> {
  try {
    return await exclusive(async () => {
      const at = now.toISOString();
      return store.recoverInterrupted((jobId) => ({
        jobId, outcome: 'failed', by: 'system', at, temporaryPassword: null, note: null,
        error: 'the job was interrupted by a restart and may have half run; check the user, and ask central to send it again if needed',
      }), at);
    });
  } catch (e) {
    if (e instanceof JobBusyError) return 0;
    throw e;
  }
}

/** The job lock: a PostgreSQL advisory lock, released with its connection if the process stops. */
export function jobRunLock(db: Kysely<any>): JobDeps['exclusive'] {
  return async (work) => {
    try {
      return await runExclusive(db, 'openldr:central-job-run', 1000, work);
    } catch (err) {
      if (err instanceof ExclusiveBusy) throw new JobBusyError();
      throw err;
    }
  };
}

/** The directory entry with exactly this username, paging past partial matches until it is found
 *  or the directory runs out. After 50 full pages of 100 it throws DirectorySearchIncompleteError:
 *  absence was never shown, so "no such user" would be a guess (Codex #684). */
export async function findDirectoryAccount(
  list: (opts: { search: string; first: number; max: number }) => Promise<{ id: string; username: string }[]>,
  username: string,
): Promise<SiteAccount | null> {
  const want = username.toLowerCase();
  for (let page = 0; page < 50; page++) {
    const hits = await list({ search: username, first: page * 100, max: 100 });
    const exact = hits.find((u) => u.username.toLowerCase() === want);
    if (exact) return { subject: exact.id, localId: null };
    if (hits.length < 100) return null;
  }
  throw new DirectorySearchIncompleteError(username);
}

/** Jobs against this install, through the ports the Users page uses. */
export function jobDeps(ctx: AppContext): JobDeps {
  const subjectOf = (a: SiteAccount): string => (a.subject ?? a.localId)!;
  const record = (action: string, metadata: Record<string, unknown>, actor: AuditActor, entityId: string | null = null) =>
    recordAuditEvent(ctx, actor, { action, entityType: entityId ? 'user' : 'central_job', entityId: entityId ?? String(metadata.jobId ?? ''), metadata });
  return {
    decided: () => announceSiteDecision(ctx),
    store: ctx.receivedJobs,
    roleExists: async (slug) => Boolean(await ctx.roles.getBySlug(slug)),
    async findAccount(username) {
      const local = await ctx.users.getByUsername(username);
      if (local) return { subject: local.subject, localId: local.id };
      // A Keycloak user who has not signed in here yet has no local row: ask the directory, and
      // take only an exact username match. A provider that cannot be listed is a failure, not "none".
      if (!(ctx.cfg ? resolveAuthCapabilities(ctx.cfg).identityAdmin : true)) return null;
      return findDirectoryAccount((o) => ctx.auth.directory.list(o), username);
    },
    async createAccount(input, actor) {
      const user = await ctx.auth.directory.create({
        username: input.username, firstName: input.name, email: input.email, roles: [input.role],
        password: input.password, temporaryPassword: true,
      });
      await record('user.create', { username: user.username, role: input.role, source: 'central job' }, actor, user.id);
    },
    async disableAccount(account, actor) {
      const providerAdmin = ctx.cfg ? resolveAuthCapabilities(ctx.cfg).identityAdmin : true;
      const target = providerAdmin && account.subject ? { providerSubject: account.subject }
        : account.localId ? { localId: account.localId } : { providerSubject: account.subject! };
      await setAccountStatus(ctx, target, false, actor);
    },
    async resetPassword(account, password, actor) {
      await ctx.auth.resetPassword(subjectOf(account), password, true);
      await record('user.reset_password', { temporary: true, source: 'central job' }, actor, subjectOf(account));
    },
    signOut: (account) => ctx.auth.forceLogout(subjectOf(account)),
    newPassword: generateTemporaryPassword,
    seal: (p) => ctx.encryptSecret(p),
    audit: (action, metadata, actor) => record(action, metadata, actor),
    exclusive: jobRunLock(ctx.internalDb),
    logger: ctx.logger,
    now: () => new Date(),
  };
}
