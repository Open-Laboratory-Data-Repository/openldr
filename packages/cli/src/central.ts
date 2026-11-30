import {
  applyDeps, applySitePlan, createAppContext, declineSitePlan, planDifference, planDifferenceDeps, StalePlanError, type AuditActor,
  approveSiteJob, declineSiteJob, jobDeps,
} from '@openldr/bootstrap';
import { createHash } from 'node:crypto';
import { loadConfig } from '@openldr/config';
import { parseSitePlan, parseSiteJob, type SiteJob } from '@openldr/sync';
import { cliActor } from './cli-actor';
import { servedCaller } from './served-caller';

// `openldr central changes|approve|decline` — central management slice 2, at a site. The same
// bootstrap functions the /api/central-changes routes call. Approval is the revision number: no
// --force, because naming the revision is the confirmation.

interface JsonOpt { json: boolean }

// Text from central or a registry goes to a terminal: show line breaks and control characters as
// escapes, so a value cannot start a new line or move the cursor. --json stays exact.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;
const safe = (v: string): string => v.replace(CONTROL, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

const emit = (json: boolean, payload: unknown, human: string): void => {
  process.stdout.write(json ? JSON.stringify(payload, null, 2) + '\n' : human + '\n');
};
const fail = (json: boolean, message: string): number => {
  if (json) process.stdout.write(JSON.stringify({ error: message }, null, 2) + '\n');
  else process.stderr.write(message + '\n');
  return 1;
};
// A positive whole number that fits received_plan.revision (a Postgres integer).
const revisionOf = (raw: string): number | null => {
  if (!/^[1-9]\d{0,9}$/.test(raw)) return null;
  const n = Number(raw);
  return n <= 2147483647 ? n : null;
};

/** A short fingerprint of the changes shown, permissions included. `central changes` prints it and
 *  `central approve` must be given it, so approval covers exactly what the operator saw. */
export function seenFingerprint(steps: Step[]): string {
  const shown = steps.map((s) => [s.kind, s.id, s.from, s.to, [...(s.capabilities ?? [])].sort()]);
  return createHash('sha256').update(JSON.stringify(shown)).digest('hex').slice(0, 12);
}

/** A job in plain words: "add user ana as tech", "disable user ben", "reset the password of cy". */
const jobWords = (j: SiteJob): string =>
  j.kind === 'add_user' ? `add user ${j.username} as ${j.role}` : j.kind === 'disable_user' ? `disable user ${j.username}` : `reset the password of ${j.username}`;

type Step = { kind: string; id: string; from: string | null; to: string; first?: boolean; capabilities?: string[]; problem: string | null };
// Slice 4: the same words Studio uses for an OpenLDR update.
const RESTART_WARNING = 'OpenLDR will restart. Sign-ins end for a few minutes.';
const resultName = (r: { kind: string; id: string; to: string }): string => (r.kind === 'openldr' ? `OpenLDR ${r.to}` : `${r.kind} ${r.id} ${r.to}`);
const stepLine = (s: Step): string => {
  const head = s.kind === 'openldr'
    ? `Update OpenLDR ${s.from} to ${s.to}${s.first ? ', then the rest after the restart' : ''}`
    : s.kind === 'setting'
    ? `set ${s.id} ${s.from} -> ${s.to}`
    : s.from === null ? `install ${s.kind} ${s.id} ${s.to}` : `update ${s.kind} ${s.id} ${s.from} -> ${s.to}`;
  const lines = [`- ${safe(head)}`];
  if (s.capabilities && s.capabilities.length > 0) lines.push(`    permissions: ${safe(s.capabilities.join(', '))}`);
  if (s.problem) lines.push(`    problem: ${safe(s.problem)}`);
  return lines.join('\n');
};

/** Who approves: the local operator may grant anything; a served caller, their own capabilities. */
async function approver(ctx: Parameters<typeof servedCaller>[0]): Promise<{ id: string | null; name: string; capabilities: string[] | 'all'; auditActor: AuditActor }> {
  const a = cliActor();
  const caller = await servedCaller(ctx);
  const capabilities = caller === 'local' ? 'all' : caller?.capabilities ?? [];
  // The whole CLI actor goes to the audit: actor type cli locally, the served origin otherwise.
  return { id: a.actorId ?? null, name: a.actorName ?? 'cli', capabilities, auditActor: a };
}

export async function runCentralChanges(opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const row = await ctx.receivedPlan.get();
    // Slice 3: the user jobs this site received, each approved or declined on its own.
    const jobs = (await ctx.receivedJobs.list()).map((r) => ({ id: r.id, job: parseSiteJob(r.job), receivedAt: r.receivedAt.toISOString(), state: r.state, result: r.result }));
    const jobLines = jobs.map((j) => {
      const head = j.job ? `${jobWords(j.job)}, asked by ${j.job.requestedBy}` : 'a job this site cannot read';
      const line = `- job ${j.id}: ${safe(head)}, ${j.state}`;
      return j.state === 'waiting' ? `${line}\n    to approve: openldr central approve-job ${j.id}` : line;
    });
    if (!row) {
      emit(opts.json, { revision: null, jobs }, jobs.length === 0 ? 'central has not sent changes' : ['central has sent no plan', ...jobLines].join('\n'));
      return 0;
    }
    const plan = parseSitePlan(row.plan);
    const open = row.state === 'waiting' || row.state === 'failed';
    const steps = open && plan ? await planDifference(planDifferenceDeps(ctx), plan) : [];
    // seen: the fingerprint `central approve --seen` needs, for scripts that read --json.
    // Slice 4: while OpenLDR updates, the version it updates to, as the route sends it (Codex #741).
    const updatingTo = row.state === 'updating' && plan?.openldrVersion ? plan.openldrVersion : null;
    const payload = { revision: row.revision, receivedAt: row.receivedAt.toISOString(), state: row.state, ...(updatingTo ? { updatingTo } : {}), steps, result: row.result, ...(open ? { seen: seenFingerprint(steps as Step[]) } : {}), jobs };
    const state = updatingTo ? `Updating to ${updatingTo}` : row.state;
    const restarts = open && steps.some((s) => s.kind === 'openldr');
    // A failed revision names its failing step and reason first, as Studio shows it (Codex #741).
    const bad = row.state === 'failed' ? (row.result as { steps?: Array<{ kind: string; id: string; to: string; ok: boolean; error: string | null }> } | null)?.steps?.find((x) => !x.ok) : undefined;
    const human = [
      `revision ${row.revision}, ${safe(state)}, received ${row.receivedAt.toISOString()}`,
      ...(bad ? [`failed at ${safe(`${resultName(bad)}: ${bad.error ?? ''}`)}`] : []),
      ...(open ? (steps.length === 0 ? ['no changes: this site already matches'] : steps.map((s) => stepLine(s as Step))) : []),
      ...(restarts ? [RESTART_WARNING] : []),
      ...(open ? [`to approve these changes: openldr central approve ${row.revision} --seen ${seenFingerprint(steps as Step[])}`] : []),
      ...jobLines,
    ].join('\n');
    emit(opts.json, payload, human);
    return 0;
  } finally {
    await ctx.close();
  }
}

export async function runCentralApprove(revisionRaw: string, opts: JsonOpt & { seen?: string }): Promise<number> {
  const revision = revisionOf(revisionRaw);
  if (revision === null) return fail(opts.json, `not a revision number: ${safe(revisionRaw)}`);
  if (!opts.seen) return fail(opts.json, 'give --seen with the fingerprint openldr central changes prints, so approval covers what you saw');
  const ctx = await createAppContext(loadConfig());
  try {
    const row = await ctx.receivedPlan.get();
    // A revision that is not the current open one is refused before any registry read.
    if (!row || row.revision !== revision || (row.state !== 'waiting' && row.state !== 'failed')) {
      return fail(opts.json, 'this revision is no longer the current one; run openldr central changes');
    }
    const plan = parseSitePlan(row.plan);
    // The changes now must be the ones the operator saw (the fingerprint from central changes).
    // A plugin that asks for more at install time is then refused by the apply.
    const steps = plan ? await planDifference(planDifferenceDeps(ctx), plan) : [];
    if (seenFingerprint(steps as Step[]) !== opts.seen) {
      return fail(opts.json, 'the changes differ from what you saw; run openldr central changes again');
    }
    const reviewed: Record<string, string[]> = {};
    for (const s of steps) if (s.kind === 'plugin') reviewed[s.id] = s.capabilities;
    const result = await applySitePlan(applyDeps(ctx), revision, await approver(ctx), reviewed);
    if (result.outcome === 'updating') {
      const first = steps.some((s) => s.kind === 'openldr' && s.first);
      emit(opts.json, result, `revision ${revision} approved: OpenLDR updates to ${safe(result.version)} and restarts${first ? '; the rest of the plan finishes after the restart' : ''}`);
      return 0;
    }
    if (result.outcome !== 'applied') {
      const bad = result.steps.find((s) => !s.ok);
      if (opts.json) emit(true, result, '');
      else process.stderr.write(`failed at ${bad ? safe(`${resultName(bad)}: ${bad.error ?? ''}`) : 'an unknown step'}\n`);
      return 1;
    }
    emit(opts.json, result, `revision ${revision} applied`);
    return 0;
  } catch (e) {
    if (e instanceof StalePlanError || (e as Error)?.name === 'StalePlanError') return fail(opts.json, 'this revision is no longer the current one; run openldr central changes');
    throw e;
  } finally {
    await ctx.close();
  }
}

export async function runCentralDecline(revisionRaw: string, opts: JsonOpt): Promise<number> {
  const revision = revisionOf(revisionRaw);
  if (revision === null) return fail(opts.json, `not a revision number: ${safe(revisionRaw)}`);
  const ctx = await createAppContext(loadConfig());
  try {
    const a = cliActor();
    const result = await declineSitePlan(applyDeps(ctx), revision, { id: a.actorId ?? null, name: a.actorName ?? 'cli', auditActor: a });
    emit(opts.json, result, `revision ${revision} declined`);
    return 0;
  } catch (e) {
    if (e instanceof StalePlanError || (e as Error)?.name === 'StalePlanError') return fail(opts.json, 'this revision is no longer the current one, or an apply is running');
    throw e;
  } finally {
    await ctx.close();
  }
}

// Slice 3: one user job from central. The local operator may approve anything; a served caller
// needs the site's own user permission for the job, which the job checks.
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const jobRefusal = (json: boolean, e: unknown): number => {
  const name = (e as Error)?.name;
  if (name === 'StaleJobError') return fail(json, 'this job is no longer waiting; run openldr central changes');
  if (name === 'JobBusyError') return fail(json, 'another job from central is running; try again in a moment');
  if (name === 'JobNotAllowedError') return fail(json, (e as Error).message);
  throw e;
};

export async function runCentralApproveJob(jobId: string, opts: JsonOpt): Promise<number> {
  if (!JOB_ID.test(jobId)) return fail(opts.json, `not a job id: ${safe(jobId)}`);
  const ctx = await createAppContext(loadConfig());
  try {
    // A failed job's reason is printed below in plain words. The approve step also logs it as a
    // warning for the server's log; here that would repeat it as a raw JSON line, so only errors pass.
    const base = jobDeps(ctx);
    const deps = { ...base, logger: base.logger.child({}, { level: 'error' }) };
    const out = await approveSiteJob(deps, jobId.toLowerCase(), await approver(ctx));
    if (out.result.outcome !== 'done') {
      if (opts.json) emit(true, out, '');
      else process.stderr.write(`the job failed: ${safe(out.result.error ?? '')}\n`);
      return 1;
    }
    const lines = [`job ${jobId} done`];
    if (out.result.note) lines.push(`note: ${safe(out.result.note)}`);
    if (out.temporaryPassword) lines.push(`temporary password: ${out.temporaryPassword}`, 'it will not be shown again here; the user must change it at first sign-in');
    emit(opts.json, out, lines.join('\n'));
    return 0;
  } catch (e) {
    return jobRefusal(opts.json, e);
  } finally {
    await ctx.close();
  }
}

export async function runCentralDeclineJob(jobId: string, opts: JsonOpt): Promise<number> {
  if (!JOB_ID.test(jobId)) return fail(opts.json, `not a job id: ${safe(jobId)}`);
  const ctx = await createAppContext(loadConfig());
  try {
    const a = cliActor();
    const result = await declineSiteJob(jobDeps(ctx), jobId.toLowerCase(), { id: a.actorId ?? null, name: a.actorName ?? 'cli', auditActor: a });
    emit(opts.json, result, `job ${jobId} declined`);
    return 0;
  } catch (e) {
    return jobRefusal(opts.json, e);
  } finally {
    await ctx.close();
  }
}
