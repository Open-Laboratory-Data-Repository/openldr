import os from 'node:os';
import { addSiteJob, createAppContext, listSiteJobs, revealJobPassword, type JobRequester } from '@openldr/bootstrap';
import { loadConfig } from '@openldr/config';
import { cliActor } from './cli-actor';
import { servedHandoff } from './served';

// `openldr sync job ...` at central — central management slice 3. The same bootstrap functions the
// /api/settings/sync/sites/:siteId/jobs routes call. A job does nothing until the site's
// administrator approves it there. `disable-user` and `reset-password` change a person's access,
// so they refuse without --force.

interface JsonOpt { json: boolean }

// Text from a site goes to a terminal: show line breaks and control characters as escapes, so a
// value cannot start a new line or move the cursor. --json stays exact.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;
const NAMED: Record<string, string> = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };
const safe = (v: string): string => v.replace(CONTROL, (c) => NAMED[c] ?? `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const emit = (json: boolean, payload: unknown, human: string): void => {
  process.stdout.write(json ? JSON.stringify(payload, null, 2) + '\n' : human + '\n');
};
const fail = (json: boolean, message: string): number => {
  if (json) process.stdout.write(JSON.stringify({ error: message }, null, 2) + '\n');
  else process.stderr.write(safe(message) + '\n');
  return 1;
};
const KNOWN = new Set(['InvalidJobError', 'SiteNotFoundError', 'TooManyJobsError', 'JobNotFoundError', 'NotYourPasswordError', 'PasswordGoneError']);
const jobError = (json: boolean, e: unknown): number => {
  if (e instanceof Error && KNOWN.has(e.name)) return fail(json, e.message);
  throw e;
};

/** Who asks. Served, the signed-in user. Locally, the OS user who runs the command: never the
 *  --actor display name, which anyone may type, so only that OS user can read the password. */
function requester(): JobRequester {
  const audit = cliActor();
  const served = servedHandoff();
  if (served) return { key: `user:${served.caller.id}`, id: served.caller.id, name: served.caller.username, audit };
  let osUser = 'cli';
  try { osUser = os.userInfo().username || 'cli'; } catch { /* no OS user: keep 'cli' */ }
  return { key: `cli:${osUser}`, id: null, name: audit.actorName ?? osUser, audit };
}

async function withCtx(json: boolean, work: (ctx: Awaited<ReturnType<typeof createAppContext>>) => Promise<number>): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    return await work(ctx);
  } catch (e) {
    return jobError(json, e);
  } finally {
    await ctx.close();
  }
}

const queued = (siteId: string) => `sent to ${safe(siteId)}; it waits there for a site administrator`;

export async function runSyncJobAdd(siteId: string, username: string, opts: JsonOpt & { role: string; name?: string; email?: string }): Promise<number> {
  return withCtx(opts.json, async (ctx) => {
    const job = await addSiteJob(ctx, siteId, { kind: 'add_user', username, role: opts.role, name: opts.name ?? null, email: opts.email ?? null }, requester());
    emit(opts.json, job, `add user ${safe(username)}: ${queued(siteId)}`);
    return 0;
  });
}

export async function runSyncJobDisable(siteId: string, username: string, opts: JsonOpt & { force: boolean }): Promise<number> {
  if (!opts.force) return fail(opts.json, `this asks ${siteId} to turn ${username}'s account off; run again with --force`);
  return withCtx(opts.json, async (ctx) => {
    const job = await addSiteJob(ctx, siteId, { kind: 'disable_user', username }, requester());
    emit(opts.json, job, `disable user ${safe(username)}: ${queued(siteId)}`);
    return 0;
  });
}

export async function runSyncJobReset(siteId: string, username: string, opts: JsonOpt & { force: boolean }): Promise<number> {
  if (!opts.force) return fail(opts.json, `this asks ${siteId} to replace ${username}'s password; run again with --force`);
  return withCtx(opts.json, async (ctx) => {
    const job = await addSiteJob(ctx, siteId, { kind: 'reset_password', username }, requester());
    emit(opts.json, job, `reset password of ${safe(username)}: ${queued(siteId)}`);
    return 0;
  });
}

export async function runSyncJobList(siteId: string, opts: JsonOpt): Promise<number> {
  return withCtx(opts.json, async (ctx) => {
    const page = await listSiteJobs(ctx, siteId, { offset: 0, limit: 100 }, new Date(), requester().key);
    const lines = page.rows.map((r) => {
      const what = `${r.kind} ${r.username}${r.role ? ` as ${r.role}` : ''}`;
      const why = r.result?.error ? `: ${r.result.error}` : r.result?.note ? ` (${r.result.note})` : '';
      const pw = r.passwordWaiting ? `; a password waits for ${r.passwordFor}` : '';
      return safe(`${r.id}  ${what}  ${r.state}${why}  asked by ${r.requestedBy} at ${r.requestedAt}${pw}`);
    });
    emit(opts.json, page, lines.length === 0 ? `no jobs for ${safe(siteId)}` : lines.join('\n'));
    return 0;
  });
}

export async function runSyncJobPassword(siteId: string, jobId: string, opts: JsonOpt): Promise<number> {
  if (!JOB_ID.test(jobId)) return fail(opts.json, `not a job id: ${jobId}`);
  return withCtx(opts.json, async (ctx) => {
    const temporaryPassword = await revealJobPassword(ctx, siteId, jobId.toLowerCase(), requester());
    emit(opts.json, { temporaryPassword }, `temporary password: ${temporaryPassword}\nit will not be shown again; the user must change it at first sign-in`);
    return 0;
  });
}
