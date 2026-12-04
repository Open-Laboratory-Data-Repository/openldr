import { loadConfig } from '@openldr/config';
import { createAppContext, ScheduleNotFoundError, ScheduleRuleError, type ScheduleInput, type SchedulePatchInput } from '@openldr/bootstrap';
import { formatInZone } from '@openldr/reporting';
import { cliActor } from './cli-actor';
import { redactError } from './redact-error';
import { servedCaller } from './served-caller';

/**
 * `openldr report schedules list | add | change | remove | run` (schedule hour plan, Task 5). Each one
 * calls the same schedule service as the Studio routes, so it is checked, armed and audited the same
 * way; the audit actor is cliActor(). A served caller needs the key the matching route needs:
 * reports.view to list, reports.edit_templates for the rest. A local run is the machine's operator.
 */

type Verb = 'list' | 'add' | 'change' | 'remove' | 'run';
type AppCtx = Awaited<ReturnType<typeof createAppContext>>;

interface TimingFlags {
  frequency?: string;
  format?: string;
  dayOfWeek?: string;
  dayOfMonth?: string;
  hour?: string;
  timezone?: string;
  param?: string[];
}

export interface ScheduleListOpts { report?: string; json: boolean }
export interface ScheduleAddOpts extends TimingFlags { frequency: string; format: string; json: boolean }
export interface ScheduleChangeOpts extends TimingFlags { enable?: boolean; disable?: boolean; json: boolean }
export interface ScheduleRemoveOpts { force: boolean; json: boolean }
export interface ScheduleRunOpts { json: boolean }

const KEY: Record<Verb, string> = { list: 'reports.view', add: 'reports.edit_templates', change: 'reports.edit_templates', remove: 'reports.edit_templates', run: 'reports.edit_templates' };

function failer(verb: Verb, json: boolean) {
  return (msg: string): number => {
    if (json) process.stdout.write(JSON.stringify({ error: msg }) + '\n');
    else process.stderr.write(`report schedules ${verb} failed: ${msg}\n`);
    return 1;
  };
}

/** A flag value the command refuses before it opens the app. */
class FlagError extends Error {}

/**
 * Opens the app, checks a served caller's key, runs `body`, and turns every error into exit 1 through
 * `fail`, so --json always prints one value, even when the app cannot be opened.
 */
async function withService(verb: Verb, json: boolean, body: (ctx: AppCtx, fail: (msg: string) => number) => Promise<number>): Promise<number> {
  const fail = failer(verb, json);
  let ctx: AppCtx | undefined;
  try {
    ctx = await createAppContext(loadConfig());
    const caller = await servedCaller(ctx);
    if (caller !== 'local' && !caller?.capabilities.includes(KEY[verb])) return fail(`this needs ${KEY[verb]}`);
    return await body(ctx, fail);
  } catch (e) {
    if (e instanceof ScheduleRuleError || e instanceof ScheduleNotFoundError) return fail(e.message);
    return fail(redactError(e));
  } finally {
    await ctx?.close();
  }
}

/**
 * Every --param must be key=value. One that is not is refused: on `change` the parameters replace the
 * schedule's own, so a dropped filter would quietly widen the report.
 */
function parseParams(pairs: string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of pairs) {
    const idx = p.indexOf('=');
    if (idx <= 0) throw new FlagError(`parameter must be key=value: ${p}`);
    out[p.slice(0, idx)] = p.slice(idx + 1);
  }
  return out;
}

/** A blank value is refused (Number('') is 0, which would mean midnight or Sunday). Text that is not a
 *  number goes through as NaN, so the service refuses it with its own message. */
function numberFlag(flag: string, v: string): number {
  if (v.trim() === '') throw new FlagError(`${flag} is empty`);
  return Number(v);
}

/** Only the flags given. */
function timingFrom(f: TimingFlags): Partial<ScheduleInput> {
  const out: Partial<ScheduleInput> = {};
  if (f.frequency !== undefined) out.frequency = f.frequency as ScheduleInput['frequency'];
  if (f.format !== undefined) out.outputFormat = f.format as ScheduleInput['outputFormat'];
  if (f.dayOfWeek !== undefined) out.dayOfWeek = numberFlag('--day-of-week', f.dayOfWeek);
  if (f.dayOfMonth !== undefined) out.dayOfMonth = numberFlag('--day-of-month', f.dayOfMonth);
  if (f.hour !== undefined) out.runHour = numberFlag('--hour', f.hour);
  if (f.timezone !== undefined) out.timeZone = f.timezone;
  if (f.param !== undefined) out.params = parseParams(f.param);
  return out;
}

const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;

function scheduleLine(s: { id: string; reportId: string; frequency: string; dayOfWeek: number | null; dayOfMonth: number | null; outputFormat: string; enabled: boolean; nextDueAt: Date | null; runHour: number; timeZone: string }): string {
  const day = s.frequency === 'weekly' ? ` day ${s.dayOfWeek ?? 1}` : s.frequency === 'monthly' ? ` day ${s.dayOfMonth ?? 1}` : '';
  const next = s.nextDueAt ? `next ${formatInZone(new Date(s.nextDueAt), s.timeZone)}` : 'next -';
  return `  ${s.id}  ${s.reportId}  ${s.frequency}${day} at ${hh(s.runHour)} ${s.timeZone}  ${s.outputFormat}  ${next}  ${s.enabled ? 'enabled' : 'disabled'}`;
}

/** Checks the flags before the app opens: a refused flag never touches the database. */
function flagsOrFail<T>(verb: Verb, json: boolean, read: () => T): { ok: true; value: T } | { ok: false; code: number } {
  try {
    return { ok: true, value: read() };
  } catch (e) {
    if (e instanceof FlagError) return { ok: false, code: failer(verb, json)(e.message) };
    throw e;
  }
}

const PAGE = 200;

export async function runReportSchedulesList(opts: ScheduleListOpts): Promise<number> {
  return withService('list', opts.json, async (ctx) => {
    const schedules = [];
    for (let offset = 0; ; offset += PAGE) {
      const page = await ctx.reportScheduleService.list({ reportId: opts.report, limit: PAGE, offset });
      schedules.push(...page.schedules);
      if (page.schedules.length < PAGE || schedules.length >= page.total) break;
    }
    if (opts.json) process.stdout.write(JSON.stringify(schedules) + '\n');
    else process.stdout.write(schedules.length ? schedules.map(scheduleLine).join('\n') + '\n' : '(no schedules)\n');
    return 0;
  });
}

export async function runReportSchedulesAdd(reportId: string, opts: ScheduleAddOpts): Promise<number> {
  const timing = flagsOrFail('add', opts.json, () => timingFrom(opts));
  if (!timing.ok) return timing.code;
  return withService('add', opts.json, async (ctx) => {
    // A new schedule starts in this machine's zone, as Studio starts in the browser's.
    const input = {
      runHour: 6, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...timing.value,
    } as ScheduleInput;
    const s = await ctx.reportScheduleService.add(reportId, input, cliActor());
    process.stdout.write(opts.json ? JSON.stringify(s) + '\n' : `added schedule ${s.id}\n${scheduleLine(s)}\n`);
    return 0;
  });
}

export async function runReportSchedulesChange(id: string, opts: ScheduleChangeOpts): Promise<number> {
  if (opts.enable && opts.disable) return failer('change', opts.json)('choose --enable or --disable, not both');
  const timing = flagsOrFail('change', opts.json, () => timingFrom(opts));
  if (!timing.ok) return timing.code;
  return withService('change', opts.json, async (ctx) => {
    const patch: SchedulePatchInput = { ...timing.value };
    if (opts.enable) patch.enabled = true;
    if (opts.disable) patch.enabled = false;
    const s = await ctx.reportScheduleService.change(id, patch, cliActor());
    process.stdout.write(opts.json ? JSON.stringify(s) + '\n' : `changed schedule ${s.id}\n${scheduleLine(s)}\n`);
    return 0;
  });
}

export async function runReportSchedulesRemove(id: string, opts: ScheduleRemoveOpts): Promise<number> {
  if (!opts.force) return failer('remove', opts.json)('removing a schedule needs --force');
  return withService('remove', opts.json, async (ctx, fail) => {
    if (!(await ctx.reportScheduleService.remove(id, cliActor()))) return fail(`schedule not found: ${id}`);
    process.stdout.write(opts.json ? JSON.stringify({ removed: id }) + '\n' : `removed schedule ${id}\n`);
    return 0;
  });
}

export async function runReportSchedulesRun(id: string, opts: ScheduleRunOpts): Promise<number> {
  return withService('run', opts.json, async (ctx, fail) => {
    // Waits for this run's own record, even when another worker finished it.
    const run = await ctx.reportScheduleService.runNow(id, cliActor(), { wait: true });
    if (opts.json) {
      process.stdout.write(JSON.stringify(run) + '\n');
      return run.status === 'success' ? 0 : 1;
    }
    if (run.status !== 'success') return fail(`run ${run.id}: ${run.status}${run.errorMessage ? `: ${run.errorMessage}` : ''}`);
    const day = (d: Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : '-');
    process.stdout.write(`run ${run.id}: success (${run.rowCount ?? 0} rows, period ${day(run.periodStart)} to ${day(run.periodEnd)})\n`);
    return 0;
  });
}
