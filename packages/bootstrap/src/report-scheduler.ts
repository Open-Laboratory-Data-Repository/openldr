import { randomUUID } from 'node:crypto';
import * as XLSX from 'xlsx';
import { toCsv, nextRunAt, periodFor, type ScheduleFrequency, type ScheduleTiming } from '@openldr/reporting';
import type { EventingPort } from '@openldr/ports';
import type {
  ReportScheduleStore, ReportScheduleRecord, NewRunningReportRun, ScheduleRunRecord,
} from '@openldr/db';

interface ReportColumnLike { key: string; label: string }

interface SchedulerReporting {
  // Resolve a report def by id across ALL sources (data-driven + published templates). MUST NOT be
  // the catalog-only sync `list()` — that returns [] now that the catalog is retired (Slice S6),
  // which would leave `hasDateRange` false and skip from/to injection, breaking every data-driven
  // report's scheduled run (their queries declare from/to REQUIRED → substituteParams throws
  // "unbound parameter: from" → the run is recorded FAILED).
  findSummary(id: string): Promise<{ name: string; parameters?: { type: string }[] } | undefined>;
  run(id: string, params: unknown): Promise<{ columns: ReportColumnLike[]; rows: Record<string, unknown>[]; meta: { rowCount: number } }>;
  renderPdf(id: string, params: unknown): Promise<Buffer>;
}

interface SchedulerDeps {
  reporting: SchedulerReporting;
  blob: { put(key: string, body: Uint8Array | string, contentType?: string): Promise<void> };
  schedules: ReportScheduleStore;
  logger: { error(obj: unknown, msg?: string): void; warn?(obj: unknown, msg?: string): void };
  /** The clock; tests move it. */
  now?: () => Date;
  /** A fresh random token per claim or takeover; tests make them readable. */
  newToken?: () => string;
  /** How long a running row is held before recovery may take it over. Default 5 minutes. */
  leaseMs?: number;
  /** How often a running attempt renews its lease. Default 1 minute; 0 turns renewal off. */
  renewEveryMs?: number;
  /** How often the sweep runs after reconcile. Default 5 minutes. */
  sweepEveryMs?: number;
  /** How often a waiting manual run checks a row another attempt took over. Default 1 second. */
  waitPollMs?: number;
}

/** A manual run: its id at once, and its own finished record when it ends. */
export interface ManualRun { runId: string; done: Promise<ScheduleRunRecord> }

export interface ReportScheduler {
  /** Starts a manual run now. The period is the one just before the clock, in the schedule's zone. */
  runManual(scheduleId: string): Promise<ManualRun | null>;
  /** Arms a schedule: publishes a due event carrying the time it is armed for. */
  arm(eventing: EventingPort, scheduleId: string, dueAt: Date): Promise<void>;
  registerRunner(eventing: EventingPort): Promise<void>;
  /** At startup: publish every enabled schedule's armed time, then start the sweep. */
  reconcile(eventing: EventingPort): Promise<void>;
  /** Re-runs rows whose lease ran out, and re-publishes schedules overdue by more than 2 minutes. */
  sweep(eventing: EventingPort): Promise<void>;
  /** Stops the sweep timer. */
  stop(): void;
}

export const REPORT_SCHEDULE_DUE = 'report.schedule.due';
const OVERDUE_MS = 2 * 60_000;
/** Takeovers after which a run that keeps stopping is failed instead of tried again. */
const MAX_TAKEOVERS = 2;

const ymd = (d: Date) => d.toISOString().slice(0, 10);

export function timingOf(s: Pick<ReportScheduleRecord, 'frequency' | 'dayOfWeek' | 'dayOfMonth' | 'runHour' | 'timeZone'>): ScheduleTiming {
  return { frequency: s.frequency as ScheduleFrequency, dayOfWeek: s.dayOfWeek, dayOfMonth: s.dayOfMonth, runHour: s.runHour, timeZone: s.timeZone };
}

function renderXlsx(columns: ReportColumnLike[], rows: Record<string, unknown>[]): Buffer {
  const data = rows.map((r) => Object.fromEntries(columns.map((c) => [c.label, r[c.key] ?? ''])));
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Report');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export function createReportScheduler(deps: SchedulerDeps): ReportScheduler {
  const now = deps.now ?? (() => new Date());
  const newToken = deps.newToken ?? (() => randomUUID());
  const leaseMs = deps.leaseMs ?? 5 * 60_000;
  const renewEveryMs = deps.renewEveryMs ?? 60_000;
  const sweepEveryMs = deps.sweepEveryMs ?? 5 * 60_000;
  const waitPollMs = deps.waitPollMs ?? 1000;
  let sweepTimer: ReturnType<typeof setInterval> | null = null;
  const lease = (token: string) => ({ token, until: new Date(now().getTime() + leaseMs) });

  async function arm(eventing: EventingPort, scheduleId: string, dueAt: Date): Promise<void> {
    await eventing.publish({ type: REPORT_SCHEDULE_DUE, payload: { scheduleId, dueAt: dueAt.toISOString() } }, { availableAt: dueAt });
  }

  /**
   * Builds the report for a running row held under `token`, and ends the row. Only the attempt that
   * still holds the token records its file; a stale attempt's upload sits under its own key and is
   * never listed or downloaded.
   */
  async function execute(schedule: ReportScheduleRecord, run: NewRunningReportRun, token: string): Promise<ScheduleRunRecord | null> {
    const renew = renewEveryMs > 0
      ? setInterval(() => {
          void deps.schedules.renewLease(run.id, token, lease(token).until).catch((err) => deps.logger.error({ err, runId: run.id }, 'report run lease renewal failed'));
        }, renewEveryMs)
      : null;
    let finished: ScheduleRunRecord | null;
    try {
      const def = await deps.reporting.findSummary(schedule.reportId);
      const hasDateRange = def?.parameters?.some((p) => p.type === 'daterange') ?? false;
      // The parameters the run was claimed with, not the schedule's current ones: a takeover after an
      // edit renders the same report the first attempt started.
      const params: Record<string, unknown> = { ...run.params };
      if (hasDateRange && run.periodStart && run.periodEnd) { params.from = ymd(run.periodStart); params.to = ymd(run.periodEnd); }
      let bytes: Buffer; let contentType: string; let ext: string; let rowCount: number;
      if (run.outputFormat === 'pdf') {
        const result = await deps.reporting.run(schedule.reportId, params);
        rowCount = result.meta.rowCount;
        bytes = await deps.reporting.renderPdf(schedule.reportId, params);
        contentType = 'application/pdf'; ext = 'pdf';
      } else {
        const result = await deps.reporting.run(schedule.reportId, params);
        rowCount = result.meta.rowCount;
        if (run.outputFormat === 'xlsx') {
          bytes = renderXlsx(result.columns, result.rows);
          contentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'; ext = 'xlsx';
        } else {
          bytes = Buffer.from(toCsv(result.columns, result.rows), 'utf8');
          contentType = 'text/csv'; ext = 'csv';
        }
      }
      const objectKey = `report-schedules/${schedule.id}/${run.id}-${token}.${ext}`;
      await deps.blob.put(objectKey, bytes, contentType);
      finished = await deps.schedules.finishRun(run.id, token, { status: 'success', objectKey, byteSize: bytes.length, rowCount, errorMessage: null });
    } catch (err) {
      deps.logger.error({ err, scheduleId: schedule.id, runId: run.id }, 'report schedule run failed');
      finished = await deps.schedules.finishRun(run.id, token, {
        status: 'failed', objectKey: null, byteSize: null, rowCount: null,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (renew) clearInterval(renew);
    }
    if (!finished) {
      deps.logger.error({ scheduleId: schedule.id, runId: run.id }, 'report schedule run was taken over; this attempt was dropped');
      return null;
    }
    await deps.schedules.markRun(schedule.id, now());
    return finished;
  }

  async function untilEnded(runId: string): Promise<ScheduleRunRecord> {
    for (;;) {
      const row = await deps.schedules.getRun(runId);
      if (!row) throw new Error(`report run ${runId} is gone`);
      if (row.status !== 'running') return row;
      await new Promise((r) => setTimeout(r, waitPollMs));
    }
  }

  async function handleDue(eventing: EventingPort, scheduleId: string, dueAtIso: string | undefined): Promise<void> {
    const s = await deps.schedules.get(scheduleId);
    if (!s || !s.enabled) return;
    const at = now();
    // An event queued before this release carries no due time: it stands for the armed time, once due.
    const dueAt = dueAtIso ? new Date(dueAtIso) : s.nextDueAt && s.nextDueAt.getTime() <= at.getTime() ? s.nextDueAt : null;
    if (!dueAt) return;
    const def = await deps.reporting.findSummary(s.reportId);
    const token = newToken();
    const claimed = await deps.schedules.claimOccurrence(scheduleId, dueAt, (locked) => {
      // Walk the recurrence from the claimed time: the latest time at or before now sets the period
      // (one catch-up run after downtime, never a replay), and the first time after now is next.
      const timing = timingOf(locked);
      let latest = dueAt;
      let next = nextRunAt(timing, dueAt);
      while (next.getTime() <= at.getTime()) { latest = next; next = nextRunAt(timing, next); }
      const period = periodFor(locked.frequency as ScheduleFrequency, latest, locked.timeZone);
      return {
        next,
        run: {
          id: randomUUID(), scheduleId, reportId: locked.reportId, reportName: def?.name ?? locked.reportId,
          runAt: at, periodStart: period.start, periodEnd: period.end, outputFormat: locked.outputFormat,
          params: locked.params,
        },
      };
    }, lease(token));
    if (!claimed) return;
    try {
      await arm(eventing, scheduleId, claimed.next);
    } catch (err) {
      // The run still happens; the sweep re-publishes the next time once it is overdue.
      deps.logger.error({ err, scheduleId }, 'report schedule: publishing the next due event failed');
    }
    await execute(claimed.schedule, claimed.run, token);
  }

  async function sweep(eventing: EventingPort): Promise<void> {
    const at = now();
    for (const row of await deps.schedules.listExpired(at)) {
      const token = newToken();
      if (!(await deps.schedules.retakeExpired(row.id, row.attemptToken, at, lease(token)))) continue;
      // A run that stopped the server (or its worker) every time it was tried is not tried again: an
      // out-of-memory report would otherwise restart the server forever.
      if (row.takeovers >= MAX_TAKEOVERS) {
        await deps.schedules.finishRun(row.id, token, {
          status: 'failed', objectKey: null, byteSize: null, rowCount: null,
          errorMessage: `the run stopped before it finished ${row.takeovers + 1} times; it was not tried again`,
        });
        continue;
      }
      const s = await deps.schedules.get(row.scheduleId);
      if (!s) {
        await deps.schedules.finishRun(row.id, token, { status: 'failed', objectKey: null, byteSize: null, rowCount: null, errorMessage: 'the schedule was removed' });
        continue;
      }
      await execute(s, {
        id: row.id, scheduleId: row.scheduleId, reportId: row.reportId, reportName: row.reportName, runAt: row.runAt,
        periodStart: row.periodStart, periodEnd: row.periodEnd, outputFormat: row.outputFormat, params: row.params,
      }, token);
    }
    for (const s of await deps.schedules.listOverdue(new Date(at.getTime() - OVERDUE_MS))) {
      try { await arm(eventing, s.id, s.nextDueAt!); } catch (err) { deps.logger.error({ err, scheduleId: s.id }, 'report schedule: re-publishing an overdue due event failed'); }
    }
  }

  return {
    arm,
    async runManual(scheduleId) {
      const s = await deps.schedules.get(scheduleId);
      if (!s) return null;
      const at = now();
      const def = await deps.reporting.findSummary(s.reportId);
      const period = periodFor(s.frequency as ScheduleFrequency, at, s.timeZone);
      const run: NewRunningReportRun = {
        id: randomUUID(), scheduleId: s.id, reportId: s.reportId, reportName: def?.name ?? s.reportId,
        runAt: at, periodStart: period.start, periodEnd: period.end, outputFormat: s.outputFormat, params: s.params,
      };
      const token = newToken();
      await deps.schedules.startManualRun(run, lease(token));
      // When another attempt took the row over, wait for that attempt to end the row.
      const done = execute(s, run, token).then(async (rec) => rec ?? untilEnded(run.id));
      return { runId: run.id, done };
    },
    async registerRunner(eventing) {
      await eventing.subscribe(REPORT_SCHEDULE_DUE, async (event) => {
        const { scheduleId, dueAt } = event.payload as { scheduleId: string; dueAt?: string };
        await handleDue(eventing, scheduleId, dueAt);
      });
    },
    async reconcile(eventing) {
      // The sweep timer starts first, so a failure below never leaves the server without recovery.
      if (!sweepTimer && sweepEveryMs > 0) {
        sweepTimer = setInterval(() => { void sweep(eventing).catch((err) => deps.logger.error({ err }, 'report schedule sweep failed')); }, sweepEveryMs);
        sweepTimer.unref?.();
      }
      for (const s of await deps.schedules.list({})) {
        if (!s.enabled) continue;
        // Every enabled schedule's armed time is published again, even a future one: a due event lost
        // before a restart comes back, and an extra one claims nothing. One failure does not stop the rest.
        try {
          let due = s.nextDueAt;
          if (!due) {
            due = nextRunAt(timingOf(s), now());
            await deps.schedules.setNextDue(s.id, due);
          }
          await arm(eventing, s.id, due);
        } catch (err) {
          deps.logger.error({ err, scheduleId: s.id }, 'report schedule: arming at startup failed; the sweep will retry');
        }
      }
      // Not awaited: re-running a report a crash left behind must not hold up the server's start.
      void sweep(eventing).catch((err) => deps.logger.error({ err }, 'report schedule sweep failed'));
    },
    sweep,
    stop() {
      if (sweepTimer) clearInterval(sweepTimer);
      sweepTimer = null;
    },
  };
}
