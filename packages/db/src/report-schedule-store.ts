import { type Kysely, sql } from 'kysely';
import type { InternalSchema } from './schema/internal';

export type ScheduleFrequency = 'daily' | 'weekly' | 'monthly' | 'quarterly';
export type ScheduleOutputFormat = 'csv' | 'xlsx' | 'pdf';

export interface ScheduleRecord {
  id: string;
  reportId: string;
  params: Record<string, unknown>;
  frequency: ScheduleFrequency;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  outputFormat: ScheduleOutputFormat;
  enabled: boolean;
  lastRunAt: Date | null;
  nextDueAt: Date | null;
  createdBy: string | null;
  /** Local hour 0 to 23 in `timeZone`. */
  runHour: number;
  /** IANA zone name. */
  timeZone: string;
}

export interface NewSchedule {
  id: string;
  reportId: string;
  params: Record<string, unknown>;
  frequency: ScheduleFrequency;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  outputFormat: ScheduleOutputFormat;
  createdBy: string | null;
  nextDueAt: Date;
  runHour: number;
  timeZone: string;
}

export interface SchedulePatch {
  enabled?: boolean;
  frequency?: ScheduleFrequency;
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  outputFormat?: ScheduleOutputFormat;
  params?: Record<string, unknown>;
  nextDueAt?: Date;
  runHour?: number;
  timeZone?: string;
}

export interface ScheduleRunRecord {
  id: string;
  scheduleId: string;
  reportId: string;
  reportName: string;
  runAt: Date;
  periodStart: Date | null;
  periodEnd: Date | null;
  outputFormat: string;
  objectKey: string | null;
  byteSize: number | null;
  rowCount: number | null;
  status: 'running' | 'success' | 'failed';
  errorMessage: string | null;
  /** The due time a scheduled run claimed; null for a manual run. */
  dueAt: Date | null;
}

export interface NewScheduleRun extends Omit<ScheduleRunRecord, 'runAt' | 'dueAt' | 'status'> {
  runAt: Date;
  status: 'success' | 'failed';
}

/** A run about to start: the row is written as `running` before the report is built. */
export interface NewRunningRun {
  id: string;
  scheduleId: string;
  reportId: string;
  reportName: string;
  runAt: Date;
  periodStart: Date | null;
  periodEnd: Date | null;
  outputFormat: string;
  /** The report parameters for this run, kept so a takeover renders the same report. */
  params: Record<string, unknown>;
}

/** How a running row ends. */
export interface RunResult {
  status: 'success' | 'failed';
  objectKey: string | null;
  byteSize: number | null;
  rowCount: number | null;
  errorMessage: string | null;
}

/** One attempt's hold on a running row: its own random token, and when the hold runs out. */
export interface RunLease { token: string; until: Date }

/** A running row whose lease ran out, with the hold recovery takes over from. Internal to recovery. */
export interface ExpiredRun extends ScheduleRunRecord { attemptToken: string; leaseUntil: Date; params: Record<string, unknown>; takeovers: number }

export interface ReportScheduleStore {
  create(s: NewSchedule): Promise<void>;
  get(id: string): Promise<ScheduleRecord | null>;
  list(opts: { reportId?: string }): Promise<ScheduleRecord[]>;
  listPaged(opts: { reportId?: string; limit: number; offset: number }):
    Promise<{ schedules: ScheduleRecord[]; total: number }>;
  update(id: string, patch: SchedulePatch): Promise<void>;
  remove(id: string): Promise<void>;
  setNextDue(id: string, at: Date): Promise<void>;
  markRun(id: string, at: Date): Promise<void>;
  recordRun(run: NewScheduleRun): Promise<void>;
  listRuns(opts: { reportId?: string; scheduleId?: string; limit: number; offset: number }):
    Promise<{ runs: ScheduleRunRecord[]; total: number }>;
  getRun(runId: string): Promise<ScheduleRunRecord | null>;
  /**
   * Claims the run due at `dueAt`, in one transaction: locks the schedule, requires it enabled with
   * `next_due_at = dueAt`, asks `plan` (with the locked row) for the run and the next due time, writes
   * the run as `running` under `lease`, and moves `next_due_at`. Null, with nothing changed, when the
   * schedule is gone, disabled, armed for another time, or this due time was already claimed.
   */
  claimOccurrence(id: string, dueAt: Date, plan: (locked: ScheduleRecord) => { next: Date; run: NewRunningRun }, lease: RunLease):
    Promise<{ schedule: ScheduleRecord; run: NewRunningRun; next: Date } | null>;
  /** A manual run's `running` row; it has no due time. */
  startManualRun(run: NewRunningRun, lease: RunLease): Promise<void>;
  /** Extends the lease, only while the row is running under `token`. */
  renewLease(runId: string, token: string, until: Date): Promise<boolean>;
  /** Ends a running row held under `token`; null when another attempt holds it or it already ended. */
  finishRun(runId: string, token: string, result: RunResult): Promise<ScheduleRunRecord | null>;
  /** Running rows whose lease ran out before `now`, with the token held. */
  listExpired(now: Date): Promise<ExpiredRun[]>;
  /**
   * Moves a row from `oldToken` to a fresh lease, only while it is still running under that token and
   * its lease is still out at `now`. A renewal after the row was listed makes this false.
   */
  retakeExpired(runId: string, oldToken: string, now: Date, lease: RunLease): Promise<boolean>;
  /** Enabled schedules whose `next_due_at` is before `before`. */
  listOverdue(before: Date): Promise<ScheduleRecord[]>;
  /**
   * Reads the schedule under a row lock, asks `mutate` for a patch of only the fields to change, and
   * writes it in the same transaction, so two edits never write over each other from a stale read.
   * Null when there is no such schedule. An error from `mutate` rolls back.
   */
  changeLocked(id: string, mutate: (locked: ScheduleRecord) => SchedulePatch | Promise<SchedulePatch>):
    Promise<{ before: ScheduleRecord; after: ScheduleRecord } | null>;
}

function toSchedule(r: {
  id: string; report_id: string; params: Record<string, unknown>; frequency: string;
  day_of_week: number | null; day_of_month: number | null; output_format: string;
  enabled: boolean; last_run_at: Date | null; next_due_at: Date | null; created_by: string | null;
  run_hour: number; timezone: string;
}): ScheduleRecord {
  return {
    id: r.id, reportId: r.report_id, params: r.params ?? {},
    frequency: r.frequency as ScheduleFrequency, dayOfWeek: r.day_of_week, dayOfMonth: r.day_of_month,
    outputFormat: r.output_format as ScheduleOutputFormat, enabled: r.enabled,
    lastRunAt: r.last_run_at, nextDueAt: r.next_due_at, createdBy: r.created_by,
    runHour: Number(r.run_hour), timeZone: r.timezone,
  };
}

function toRun(r: {
  id: string; schedule_id: string; report_id: string; report_name: string; run_at: Date;
  period_start: Date | null; period_end: Date | null; output_format: string;
  object_key: string | null; byte_size: number | null; row_count: number | null;
  status: string; error_message: string | null; due_at: Date | null;
}): ScheduleRunRecord {
  return {
    id: r.id, scheduleId: r.schedule_id, reportId: r.report_id, reportName: r.report_name,
    runAt: r.run_at, periodStart: r.period_start, periodEnd: r.period_end,
    outputFormat: r.output_format, objectKey: r.object_key, byteSize: r.byte_size,
    rowCount: r.row_count, status: r.status as ScheduleRunRecord['status'], errorMessage: r.error_message,
    dueAt: r.due_at,
  };
}

const SCHEDULE_COLS = ['id', 'report_id', 'params', 'frequency', 'day_of_week', 'day_of_month',
  'output_format', 'enabled', 'last_run_at', 'next_due_at', 'created_by', 'run_hour', 'timezone'] as const;
const RUN_COLS = ['id', 'schedule_id', 'report_id', 'report_name', 'run_at', 'period_start',
  'period_end', 'output_format', 'object_key', 'byte_size', 'row_count', 'status', 'error_message', 'due_at'] as const;

function runningRow(run: NewRunningRun, lease: RunLease, dueAt: Date | null) {
  return {
    id: run.id, schedule_id: run.scheduleId, report_id: run.reportId, report_name: run.reportName,
    run_at: run.runAt, period_start: run.periodStart, period_end: run.periodEnd, output_format: run.outputFormat,
    object_key: null, byte_size: null, row_count: null, status: 'running', error_message: null,
    due_at: dueAt, attempt_token: lease.token, lease_until: lease.until, params: JSON.stringify(run.params ?? {}) as never,
  };
}

/** Only the columns a patch names, so an edit never rewrites a field it did not change. */
function patchColumns(patch: SchedulePatch): Record<string, unknown> {
  const set: Record<string, unknown> = { updated_at: sql`now()` };
  if (patch.enabled !== undefined) set.enabled = patch.enabled;
  if (patch.frequency !== undefined) set.frequency = patch.frequency;
  if (patch.dayOfWeek !== undefined) set.day_of_week = patch.dayOfWeek;
  if (patch.dayOfMonth !== undefined) set.day_of_month = patch.dayOfMonth;
  if (patch.outputFormat !== undefined) set.output_format = patch.outputFormat;
  if (patch.params !== undefined) set.params = JSON.stringify(patch.params) as never;
  if (patch.nextDueAt !== undefined) set.next_due_at = patch.nextDueAt;
  if (patch.runHour !== undefined) set.run_hour = patch.runHour;
  if (patch.timeZone !== undefined) set.timezone = patch.timeZone;
  return set;
}

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; message?: string };
  return e?.code === '23505' || /duplicate key value violates unique constraint/i.test(e?.message ?? '');
}

export function createReportScheduleStore(db: Kysely<InternalSchema>): ReportScheduleStore {
  const claimInTransaction: ReportScheduleStore['claimOccurrence'] = (id, dueAt, plan, lease) =>
    db.transaction().execute(async (trx) => {
        const row = await trx.selectFrom('report_schedules').select(SCHEDULE_COLS).where('id', '=', id).forUpdate().executeTakeFirst();
        if (!row || !row.enabled || !row.next_due_at || row.next_due_at.getTime() !== dueAt.getTime()) return null;
        const schedule = toSchedule(row);
        const { next, run } = plan(schedule);
        // One run per (schedule, due time). Checked under the row lock; the unique index on those two
        // columns is the backstop on PostgreSQL.
        const taken = await trx.selectFrom('report_schedule_runs').select('id')
          .where('schedule_id', '=', id).where('due_at', '=', dueAt).executeTakeFirst();
        if (taken) return null;
        await trx.insertInto('report_schedule_runs').values(runningRow(run, lease, dueAt)).execute();
        await trx.updateTable('report_schedules').set({ next_due_at: next, updated_at: sql`now()` })
          .where('id', '=', id).where('next_due_at', '=', dueAt).execute();
        return { schedule, run, next };
      });

  return {
    async create(s) {
      await db.insertInto('report_schedules').values({
        id: s.id, report_id: s.reportId, params: JSON.stringify(s.params) as never,
        frequency: s.frequency, day_of_week: s.dayOfWeek, day_of_month: s.dayOfMonth,
        output_format: s.outputFormat, created_by: s.createdBy, next_due_at: s.nextDueAt,
        run_hour: s.runHour, timezone: s.timeZone,
      }).execute();
    },
    async get(id) {
      const r = await db.selectFrom('report_schedules').select(SCHEDULE_COLS).where('id', '=', id).executeTakeFirst();
      return r ? toSchedule(r) : null;
    },
    async list({ reportId }) {
      let q = db.selectFrom('report_schedules').select(SCHEDULE_COLS);
      if (reportId) q = q.where('report_id', '=', reportId);
      return (await q.orderBy('created_at', 'desc').execute()).map(toSchedule);
    },
    async listPaged({ reportId, limit, offset }) {
      let q = db.selectFrom('report_schedules').select(SCHEDULE_COLS);
      if (reportId) q = q.where('report_id', '=', reportId);
      // id breaks ties, so a page never repeats or skips a schedule made in the same instant.
      const rows = await q.orderBy('created_at', 'desc').orderBy('id').limit(limit).offset(offset).execute();
      let cq = db.selectFrom('report_schedules').select((eb) => eb.fn.countAll<number>().as('total'));
      if (reportId) cq = cq.where('report_id', '=', reportId);
      const c = await cq.executeTakeFirst();
      return { schedules: rows.map(toSchedule), total: Number(c?.total ?? 0) };
    },
    async update(id, patch) {
      await db.updateTable('report_schedules').set(patchColumns(patch)).where('id', '=', id).execute();
    },
    async remove(id) { await db.deleteFrom('report_schedules').where('id', '=', id).execute(); },
    async setNextDue(id, at) {
      await db.updateTable('report_schedules').set({ next_due_at: at, updated_at: sql`now()` }).where('id', '=', id).execute();
    },
    async markRun(id, at) {
      await db.updateTable('report_schedules').set({ last_run_at: at, updated_at: sql`now()` }).where('id', '=', id).execute();
    },
    async recordRun(run) {
      await db.insertInto('report_schedule_runs').values({
        id: run.id, schedule_id: run.scheduleId, report_id: run.reportId, report_name: run.reportName,
        run_at: run.runAt, period_start: run.periodStart, period_end: run.periodEnd,
        output_format: run.outputFormat, object_key: run.objectKey, byte_size: run.byteSize,
        row_count: run.rowCount, status: run.status, error_message: run.errorMessage,
      }).execute();
    },
    async listRuns({ reportId, scheduleId, limit, offset }) {
      let q = db.selectFrom('report_schedule_runs').select(RUN_COLS);
      if (reportId) q = q.where('report_id', '=', reportId);
      if (scheduleId) q = q.where('schedule_id', '=', scheduleId);
      const rows = await q.orderBy('created_at', 'desc').limit(limit).offset(offset).execute();
      let cq = db.selectFrom('report_schedule_runs').select((eb) => eb.fn.countAll<number>().as('total'));
      if (reportId) cq = cq.where('report_id', '=', reportId);
      if (scheduleId) cq = cq.where('schedule_id', '=', scheduleId);
      const c = await cq.executeTakeFirst();
      return { runs: rows.map(toRun), total: Number(c?.total ?? 0) };
    },
    async getRun(runId) {
      const r = await db.selectFrom('report_schedule_runs').select(RUN_COLS).where('id', '=', runId).executeTakeFirst();
      return r ? toRun(r) : null;
    },
    async claimOccurrence(id, dueAt, plan, lease) {
      try {
        return await claimInTransaction(id, dueAt, plan, lease);
      } catch (err) {
        // Another claim of the same (schedule, due time) got there first: the unique index refused the
        // second row. That is the same outcome as finding the row, not a failure. Any other clash is.
        if (isUniqueViolation(err)) {
          const other = await db.selectFrom('report_schedule_runs').select('id')
            .where('schedule_id', '=', id).where('due_at', '=', dueAt).executeTakeFirst();
          if (other) return null;
        }
        throw err;
      }
    },
    async startManualRun(run, lease) {
      await db.insertInto('report_schedule_runs').values(runningRow(run, lease, null)).execute();
    },
    async renewLease(runId, token, until) {
      const r = await db.updateTable('report_schedule_runs').set({ lease_until: until })
        .where('id', '=', runId).where('status', '=', 'running').where('attempt_token', '=', token).executeTakeFirst();
      return Number(r.numUpdatedRows) > 0;
    },
    async finishRun(runId, token, result) {
      const r = await db.updateTable('report_schedule_runs').set({
        status: result.status, object_key: result.objectKey, byte_size: result.byteSize,
        row_count: result.rowCount, error_message: result.errorMessage, lease_until: null,
      }).where('id', '=', runId).where('status', '=', 'running').where('attempt_token', '=', token).executeTakeFirst();
      if (Number(r.numUpdatedRows) === 0) return null;
      const row = await db.selectFrom('report_schedule_runs').select(RUN_COLS).where('id', '=', runId).executeTakeFirst();
      return row ? toRun(row) : null;
    },
    async listExpired(now) {
      const rows = await db.selectFrom('report_schedule_runs').select([...RUN_COLS, 'attempt_token', 'lease_until', 'params', 'takeovers'])
        .where('status', '=', 'running').where('lease_until', '<', now).orderBy('id').execute();
      return rows.map((r) => ({
        ...toRun(r), attemptToken: r.attempt_token ?? '', leaseUntil: r.lease_until!, takeovers: Number(r.takeovers ?? 0),
        params: (typeof r.params === 'string' ? JSON.parse(r.params) : r.params) ?? {},
      }));
    },
    async retakeExpired(runId, oldToken, now, lease) {
      const r = await db.updateTable('report_schedule_runs')
        .set((eb) => ({ attempt_token: lease.token, lease_until: lease.until, takeovers: eb('takeovers', '+', 1) }))
        .where('id', '=', runId).where('status', '=', 'running').where('attempt_token', '=', oldToken)
        .where('lease_until', '<', now).executeTakeFirst();
      return Number(r.numUpdatedRows) > 0;
    },
    async changeLocked(id, mutate) {
      return db.transaction().execute(async (trx) => {
        const row = await trx.selectFrom('report_schedules').select(SCHEDULE_COLS).where('id', '=', id).forUpdate().executeTakeFirst();
        if (!row) return null;
        const before = toSchedule(row);
        const patch = await mutate(before);
        await trx.updateTable('report_schedules').set(patchColumns(patch)).where('id', '=', id).execute();
        const after = await trx.selectFrom('report_schedules').select(SCHEDULE_COLS).where('id', '=', id).executeTakeFirstOrThrow();
        return { before, after: toSchedule(after) };
      });
    },
    async listOverdue(before) {
      const rows = await db.selectFrom('report_schedules').select(SCHEDULE_COLS)
        .where('enabled', '=', true).where('next_due_at', '<', before).orderBy('id').execute();
      return rows.map(toSchedule);
    },
  };
}
