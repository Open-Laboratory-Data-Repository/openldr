import { randomUUID } from 'node:crypto';
import { isValidTimeZone, nextRunAt } from '@openldr/reporting';
import type { EventingPort } from '@openldr/ports';
import type { ReportScheduleStore, ReportScheduleRecord, ScheduleRunRecord } from '@openldr/db';
import { timingOf, type ReportScheduler } from './report-scheduler';
import type { AuditActor, AuditDetails } from './record-audit';

/**
 * Report schedules for the routes and the CLI (schedule hour plan, Task 3). Both call this one service,
 * so a schedule made from Studio and one made from `openldr report schedules` are checked, armed and
 * audited the same way.
 */

export type ScheduleFrequency = ReportScheduleRecord['frequency'];
export type ScheduleOutputFormat = ReportScheduleRecord['outputFormat'];

/** Timing or format that breaks the rules. A 400 on the wire. */
export class ScheduleRuleError extends Error {
  constructor(message: string) { super(message); this.name = 'ScheduleRuleError'; }
}

/** No such report or schedule. RP0002 (404) on the wire. */
export class ScheduleNotFoundError extends Error {
  constructor(message: string) { super(message); this.name = 'ScheduleNotFoundError'; }
}

export interface ScheduleInput {
  frequency: ScheduleFrequency;
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  outputFormat: ScheduleOutputFormat;
  params?: Record<string, string>;
  /** Local hour 0 to 23. Default 6. */
  runHour?: number;
  /** IANA zone name. Default UTC. */
  timeZone?: string;
}

export type SchedulePatchInput = Partial<ScheduleInput> & { enabled?: boolean };

export interface ReportScheduleService {
  list(opts: { reportId?: string; limit: number; offset: number }): Promise<{ schedules: ReportScheduleRecord[]; total: number }>;
  get(id: string): Promise<ReportScheduleRecord | null>;
  add(reportId: string, input: ScheduleInput, actor: AuditActor): Promise<ReportScheduleRecord>;
  change(id: string, patch: SchedulePatchInput, actor: AuditActor): Promise<ReportScheduleRecord>;
  remove(id: string, actor: AuditActor): Promise<boolean>;
  runNow(id: string, actor: AuditActor, opts: { wait: true }): Promise<ScheduleRunRecord>;
  runNow(id: string, actor: AuditActor, opts?: { wait?: false }): Promise<{ runId: string }>;
}

interface ServiceDeps {
  schedules: ReportScheduleStore;
  reporting: { findSummary(id: string): Promise<unknown> };
  eventing: EventingPort;
  scheduler: Pick<ReportScheduler, 'arm' | 'runManual'>;
  audit(actor: AuditActor, d: AuditDetails): Promise<void>;
  now?: () => Date;
  logger?: { error(obj: unknown, msg?: string): void };
}

const FREQUENCIES = new Set(['daily', 'weekly', 'monthly', 'quarterly']);
const FORMATS = new Set(['csv', 'xlsx', 'pdf']);

function check(t: { frequency: string; dayOfWeek: number | null; dayOfMonth: number | null; outputFormat: string; runHour: number; timeZone: string }): void {
  if (!FREQUENCIES.has(t.frequency)) throw new ScheduleRuleError(`frequency must be daily, weekly, monthly or quarterly, not ${t.frequency}`);
  if (!FORMATS.has(t.outputFormat)) throw new ScheduleRuleError(`format must be csv, xlsx or pdf, not ${t.outputFormat}`);
  if (!Number.isInteger(t.runHour) || t.runHour < 0 || t.runHour > 23) throw new ScheduleRuleError(`hour must be a whole number from 0 to 23, not ${t.runHour}`);
  if (!isValidTimeZone(t.timeZone)) throw new ScheduleRuleError(`timezone must be a zone name such as Africa/Maputo, not ${t.timeZone || '(empty)'}`);
  if (t.dayOfWeek !== null && (!Number.isInteger(t.dayOfWeek) || t.dayOfWeek < 0 || t.dayOfWeek > 6)) throw new ScheduleRuleError(`day of week must be 0 (Sunday) to 6, not ${t.dayOfWeek}`);
  if (t.dayOfMonth !== null && (!Number.isInteger(t.dayOfMonth) || t.dayOfMonth < 1 || t.dayOfMonth > 28)) throw new ScheduleRuleError(`day of month must be 1 to 28, not ${t.dayOfMonth}`);
}

export function createReportScheduleService(deps: ServiceDeps): ReportScheduleService {
  const now = deps.now ?? (() => new Date());
  const entity = (id: string) => ({ entityType: 'report-schedule', entityId: id });

  /**
   * Publishes the due event after the change is saved. A failure here does not undo the save or fail
   * the caller: a retry would make a second schedule. The sweep re-publishes it once it is overdue.
   */
  async function armSaved(id: string, dueAt: Date): Promise<void> {
    try {
      await deps.scheduler.arm(deps.eventing, id, dueAt);
    } catch (err) {
      deps.logger?.error({ err, scheduleId: id }, 'report schedule saved, but publishing its due event failed; the sweep will retry');
    }
  }

  async function must(id: string): Promise<ReportScheduleRecord> {
    const s = await deps.schedules.get(id);
    if (!s) throw new ScheduleNotFoundError(`schedule not found: ${id}`);
    return s;
  }

  async function runNow(id: string, actor: AuditActor, opts?: { wait?: boolean }): Promise<ScheduleRunRecord | { runId: string }> {
    await must(id);
    const started = await deps.scheduler.runManual(id);
    if (!started) throw new ScheduleNotFoundError(`schedule not found: ${id}`);
    await deps.audit(actor, { action: 'report.schedule.run', ...entity(id), metadata: { runId: started.runId } });
    if (opts?.wait) return started.done;
    void started.done.catch(() => {});
    return { runId: started.runId };
  }

  return {
    list: (opts) => deps.schedules.listPaged(opts),
    get: (id) => deps.schedules.get(id),

    async add(reportId, input, actor) {
      const t = {
        frequency: input.frequency, dayOfWeek: input.dayOfWeek ?? null, dayOfMonth: input.dayOfMonth ?? null,
        outputFormat: input.outputFormat, runHour: input.runHour ?? 6, timeZone: input.timeZone ?? 'UTC',
      };
      check(t);
      if (!(await deps.reporting.findSummary(reportId))) throw new ScheduleNotFoundError(`report not found: ${reportId}`);
      const id = randomUUID();
      const nextDueAt = nextRunAt(timingOf(t), now());
      await deps.schedules.create({
        id, reportId, params: input.params ?? {}, ...t, createdBy: actor.actorId ?? null, nextDueAt,
      });
      await armSaved(id, nextDueAt);
      const created = await must(id);
      await deps.audit(actor, { action: 'report.schedule.create', ...entity(id), after: created });
      return created;
    },

    async change(id, patch, actor) {
      let nextDueAt: Date | undefined;
      // Merged and written under the row lock, and only the fields this change names are written, so a
      // concurrent edit of another field is neither undone nor left with a next time worked out from
      // stale timing.
      const done = await deps.schedules.changeLocked(id, (before) => {
        const t = {
          frequency: patch.frequency ?? before.frequency,
          dayOfWeek: patch.dayOfWeek !== undefined ? patch.dayOfWeek : before.dayOfWeek,
          dayOfMonth: patch.dayOfMonth !== undefined ? patch.dayOfMonth : before.dayOfMonth,
          outputFormat: patch.outputFormat ?? before.outputFormat,
          runHour: patch.runHour ?? before.runHour,
          timeZone: patch.timeZone ?? before.timeZone,
        };
        check(t);
        const enabled = patch.enabled ?? before.enabled;
        const timingChanged = t.frequency !== before.frequency || t.dayOfWeek !== before.dayOfWeek
          || t.dayOfMonth !== before.dayOfMonth || t.runHour !== before.runHour || t.timeZone !== before.timeZone;
        // A timing change, or turning a schedule back on, arms it afresh from now. The old due event
        // then no longer matches next_due_at and claims nothing.
        nextDueAt = enabled && (timingChanged || !before.enabled) ? nextRunAt(timingOf(t), now()) : undefined;
        return {
          ...(patch.frequency !== undefined ? { frequency: patch.frequency } : {}),
          ...(patch.dayOfWeek !== undefined ? { dayOfWeek: patch.dayOfWeek } : {}),
          ...(patch.dayOfMonth !== undefined ? { dayOfMonth: patch.dayOfMonth } : {}),
          ...(patch.outputFormat !== undefined ? { outputFormat: patch.outputFormat } : {}),
          ...(patch.runHour !== undefined ? { runHour: patch.runHour } : {}),
          ...(patch.timeZone !== undefined ? { timeZone: patch.timeZone } : {}),
          ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
          ...(patch.params !== undefined ? { params: patch.params } : {}),
          ...(nextDueAt ? { nextDueAt } : {}),
        };
      });
      if (!done) throw new ScheduleNotFoundError(`schedule not found: ${id}`);
      if (nextDueAt) await armSaved(id, nextDueAt);
      await deps.audit(actor, { action: 'report.schedule.update', ...entity(id), before: done.before, after: done.after });
      return done.after;
    },

    async remove(id, actor) {
      const before = await deps.schedules.get(id);
      if (!before) return false;
      await deps.schedules.remove(id);
      await deps.audit(actor, { action: 'report.schedule.delete', ...entity(id), before });
      return true;
    },

    runNow: runNow as ReportScheduleService['runNow'],
  };
}
