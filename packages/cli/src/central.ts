import {
  applyDeps, applySitePlan, createAppContext, declineSitePlan, planDifference, planDifferenceDeps, StalePlanError, type AuditActor,
} from '@openldr/bootstrap';
import { createHash } from 'node:crypto';
import { loadConfig } from '@openldr/config';
import { parseSitePlan } from '@openldr/sync';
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

type Step = { kind: string; id: string; from: string | null; to: string; capabilities?: string[]; problem: string | null };
const stepLine = (s: Step): string => {
  const head = s.kind === 'setting'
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
    if (!row) {
      emit(opts.json, { revision: null }, 'central has not sent changes');
      return 0;
    }
    const plan = parseSitePlan(row.plan);
    const open = row.state === 'waiting' || row.state === 'failed';
    const steps = open && plan ? await planDifference(planDifferenceDeps(ctx), plan) : [];
    // seen: the fingerprint `central approve --seen` needs, for scripts that read --json.
    const payload = { revision: row.revision, receivedAt: row.receivedAt.toISOString(), state: row.state, steps, result: row.result, ...(open ? { seen: seenFingerprint(steps as Step[]) } : {}) };
    const human = [
      `revision ${row.revision}, ${row.state}, received ${row.receivedAt.toISOString()}`,
      ...(open ? (steps.length === 0 ? ['no changes: this site already matches'] : steps.map((s) => stepLine(s as Step))) : []),
      ...(open ? [`to approve these changes: openldr central approve ${row.revision} --seen ${seenFingerprint(steps as Step[])}`] : []),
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
    if (result.outcome !== 'applied') {
      const bad = result.steps.find((s) => !s.ok);
      if (opts.json) emit(true, result, '');
      else process.stderr.write(`failed at ${bad ? safe(`${bad.kind} ${bad.id} ${bad.to}: ${bad.error ?? ''}`) : 'an unknown step'}\n`);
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
