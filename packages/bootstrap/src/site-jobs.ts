import { randomUUID } from 'node:crypto';
import { parseJobResult, parseSiteJob, SITE_JOBS_MAX_OPEN, type JobResult, type SiteJob } from '@openldr/sync';
import { SiteNotFoundError } from './enrollment';
import { recordAuditEvent, type AuditActor } from './record-audit';
import { announceSiteChange } from './site-change';
// Type-only: index.ts re-exports this module, so a value import of AppContext would make a cycle.
import type { AppContext } from './index';

// Central management slice 3, central side: the user jobs IT asks one site to run, served to that
// site, and the results it sends back. A temporary password from a site is sealed at rest, read
// once by the IT user who asked, and deleted then or 7 days after it arrived. It is never written
// to a log, the audit, an error or a listed job. One set of functions for the settings routes, the
// machine routes and the CLI.

export const JOB_PASSWORD_DAYS = 7;

/** The central user asking. `key` decides who may read a password: 'user:<id>' for a signed-in
 *  user (Studio or served CLI), 'cli:<OS user>' for a local CLI command. Never the display name. */
export interface JobRequester { key: string; id: string | null; name: string; audit: AuditActor }

export interface SiteJobView {
  id: string;
  kind: SiteJob['kind'];
  username: string;
  role: string | null;
  name: string | null;
  email: string | null;
  requestedBy: string;
  requestedAt: string;
  state: 'waiting' | 'done' | 'declined' | 'failed';
  /** The site's result, never with a password. */
  result: JobResult | null;
  passwordWaiting: boolean;
  /** Who may read the waiting password, by name. */
  passwordFor: string | null;
  /** True when the viewer passed to listSiteJobs is the one who may read it. */
  passwordIsMine: boolean;
}

export class InvalidJobError extends Error { constructor() { super('invalid job'); this.name = 'InvalidJobError'; } }
export class TooManyJobsError extends Error {
  constructor(public siteId: string) { super(`site ${siteId} already has ${SITE_JOBS_MAX_OPEN} jobs waiting`); this.name = 'TooManyJobsError'; }
}
export class JobNotFoundError extends Error { constructor() { super('job not found'); this.name = 'JobNotFoundError'; } }
export class NotYourPasswordError extends Error {
  constructor(public owner: string) { super(`only ${owner}, who asked, may read this password`); this.name = 'NotYourPasswordError'; }
}
export class PasswordGoneError extends Error {
  constructor() { super('this password was already shown, or more than 7 days have passed'); this.name = 'PasswordGoneError'; }
}

type Ctx = Pick<AppContext, 'syncSites' | 'siteJobs' | 'audit' | 'logger' | 'encryptSecret' | 'decryptSecret' | 'siteSignal' | 'internalDb'>;

async function requireSite(ctx: Ctx, siteId: string, active: boolean): Promise<void> {
  const site = await ctx.syncSites.get(siteId);
  if (!site || (active && site.status !== 'active')) throw new SiteNotFoundError(siteId);
}

const withoutPassword = (r: JobResult): JobResult => ({ ...r, temporaryPassword: null });

/** Asks the site to run one job. Throws InvalidJobError, SiteNotFoundError or TooManyJobsError. */
export async function addSiteJob(ctx: Ctx, siteId: string, input: unknown, by: JobRequester, now = new Date()): Promise<SiteJob> {
  const i = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const job = parseSiteJob({
    id: randomUUID(),
    kind: i.kind,
    username: typeof i.username === 'string' ? i.username.trim() : i.username,
    role: i.role ?? null,
    name: i.name ?? null,
    email: i.email ?? null,
    requestedBy: by.name,
    requestedAt: now.toISOString(),
  });
  if (!job) throw new InvalidJobError();
  await requireSite(ctx, siteId, true);
  const added = await ctx.siteJobs.addIfRoom(siteId, job, { id: by.id, name: by.name, key: by.key }, SITE_JOBS_MAX_OPEN);
  if (added === 'unavailable') throw new SiteNotFoundError(siteId);
  if (added === 'full') throw new TooManyJobsError(siteId);
  await recordAuditEvent(ctx, by.audit, {
    action: 'central.job.add', entityType: 'sync_site', entityId: siteId,
    metadata: { jobId: job.id, kind: job.kind, username: job.username, role: job.role },
  });
  // A site holding a live link gets the job now, not at its next cycle.
  await announceSiteChange(ctx, siteId);
  return job;
}

/** The site's jobs, newest first. Deletes passwords past their 7 days first. */
export async function listSiteJobs(ctx: Ctx, siteId: string, page: { offset: number; limit: number }, now = new Date(), viewerKey?: string): Promise<{ rows: SiteJobView[]; total: number }> {
  await requireSite(ctx, siteId, false);
  await ctx.siteJobs.deleteExpiredSecrets(now);
  const { rows, total } = await ctx.siteJobs.list(siteId, page);
  const views: SiteJobView[] = [];
  for (const r of rows) {
    const job = parseSiteJob(r.job);
    if (!job) continue;
    const result = r.result === null ? null : parseJobResult(r.result);
    views.push({
      id: job.id, kind: job.kind, username: job.username, role: job.role, name: job.name, email: job.email,
      requestedBy: job.requestedBy, requestedAt: job.requestedAt, state: r.state,
      result: result ? withoutPassword(result) : null,
      passwordWaiting: r.passwordWaiting,
      passwordFor: r.passwordWaiting ? r.requestedByName : null,
      passwordIsMine: r.passwordWaiting && viewerKey !== undefined && viewerKey === r.requestedByKey,
    });
  }
  return { rows: views, total };
}

/** What a site gets when it asks: its waiting jobs, oldest first. */
export async function serveJobs(ctx: Ctx, siteId: string): Promise<SiteJob[]> {
  const raw = await ctx.siteJobs.listOpen(siteId);
  return raw.map(parseSiteJob).filter((j): j is SiteJob => j !== null);
}

/** A site's result for one of its jobs. The first result wins; a repeat is `already`, so the site
 *  stops resending. A password must come with a done add or reset, and with nothing else. */
export async function takeJobResult(ctx: Ctx, siteId: string, raw: unknown, now = new Date()): Promise<'stored' | 'already' | 'invalid'> {
  const result = parseJobResult(raw);
  if (!result) return 'invalid';
  const row = await ctx.siteJobs.get(siteId, result.jobId);
  const job = row ? parseSiteJob(row.job) : null;
  if (!row || !job) return 'invalid';
  const makesPassword = job.kind === 'add_user' || job.kind === 'reset_password';
  const needsPassword = result.outcome === 'done' && makesPassword;
  if (needsPassword !== (result.temporaryPassword !== null)) return 'invalid';
  await ctx.siteJobs.deleteExpiredSecrets(now);
  const sealed = result.temporaryPassword === null ? null : ctx.encryptSecret(result.temporaryPassword);
  const until = sealed === null ? null : new Date(now.getTime() + JOB_PASSWORD_DAYS * 86_400_000);
  const stored = await ctx.siteJobs.putResult(siteId, job.id, withoutPassword(result), result.outcome, sealed, until);
  if (stored === 'unknown') return 'invalid';
  if (stored === 'stored') {
    await recordAuditEvent(ctx, { actorType: 'system', actorId: null, actorName: `site ${siteId}` }, {
      action: 'central.job.result', entityType: 'sync_site', entityId: siteId,
      // Not the site's error text: it may carry an identity provider's message. The job keeps it.
      metadata: { jobId: job.id, kind: job.kind, username: job.username, outcome: result.outcome, by: result.by },
    });
  }
  return stored;
}

/** The waiting password, once, to the requester only. Checks who asks before anything is used up. */
export async function revealJobPassword(ctx: Ctx, siteId: string, jobId: string, by: JobRequester, now = new Date()): Promise<string> {
  const row = await ctx.siteJobs.get(siteId, jobId);
  if (!row) throw new JobNotFoundError();
  if (row.requestedByKey !== by.key) throw new NotYourPasswordError(row.requestedByName);
  // The claim opens the password first, then deletes it with a statement that checks the
  // requester and the deadline again: a failed open leaves it in place.
  const password = await ctx.siteJobs.claimSecret(siteId, jobId, by.key, now, (sealed) => ctx.decryptSecret(sealed));
  if (password === null) throw new PasswordGoneError();
  await recordAuditEvent(ctx, by.audit, {
    action: 'central.job.password_shown', entityType: 'sync_site', entityId: siteId, metadata: { jobId },
  });
  return password;
}

/** Deletes every password past its 7 days. The server runs this on a timer, so an idle central
 *  still forgets them. Returns how many. */
export async function sweepJobSecrets(ctx: Pick<AppContext, 'siteJobs'>, now = new Date()): Promise<number> {
  return ctx.siteJobs.deleteExpiredSecrets(now);
}
