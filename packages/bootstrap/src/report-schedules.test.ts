import { describe, it, expect } from 'vitest';
import { makeMigratedDb } from '@openldr/db/testing';
import { createReportScheduleStore } from '@openldr/db';
import { createReportScheduler } from './report-scheduler';
import { createReportScheduleService, ScheduleNotFoundError, ScheduleRuleError } from './report-schedules';
import type { AuditActor } from './record-audit';

// Schedule hour plan, Task 3. The runner and the service run against the real schedule store on pg-mem,
// with an in-memory event bus and a clock the test moves. The row lock and the unique key are proved on
// PostgreSQL in report-schedule-store.live.test.ts.

const ACTOR: AuditActor = { actorType: 'user', actorId: 'u1', actorName: 'ana' };
const DUE = 'report.schedule.due';

type Payload = { scheduleId: string; dueAt?: string };

async function world(start = '2026-06-01T10:00:00Z', opts: { renewEveryMs?: number; sweepEveryMs?: number } = {}) {
  const db = await makeMigratedDb();
  const store = createReportScheduleStore(db);
  let now = new Date(start);
  const clock = { now: () => new Date(now), set: (iso: string) => { now = new Date(iso); }, add: (ms: number) => { now = new Date(now.getTime() + ms); } };

  const published: (Payload & { availableAt?: Date })[] = [];
  const handlers = new Map<string, (e: any) => Promise<void>>();
  let failPublishes = 0;
  let beforePublish: (() => Promise<void>) | null = null;
  const eventing = {
    healthCheck: async () => ({ ok: true }) as any,
    async publish(e: { type: string; payload: unknown }, o?: { availableAt?: Date }) {
      if (beforePublish) { const f = beforePublish; beforePublish = null; await f(); }
      if (failPublishes > 0) { failPublishes -= 1; throw new Error('bus down'); }
      published.push({ ...(e.payload as Payload), availableAt: o?.availableAt });
    },
    async subscribe(type: string, h: (e: any) => Promise<void>) { handlers.set(type, h); },
  };

  // Each render returns a different row, so two attempts write different bytes.
  const renders: Record<string, unknown>[] = [];
  const holds: Promise<void>[] = [];
  let failRenders = 0;
  const reporting = {
    findSummary: async (id: string) => (id === 'r1' || id === 'r-data'
      ? { name: id === 'r1' ? 'Report one' : 'Data report', parameters: [{ type: 'daterange' }] }
      : undefined),
    run: async (_id: string, params: Record<string, unknown>) => {
      renders.push(params);
      const n = renders.length;
      const hold = holds.shift();
      if (hold) await hold;
      if (failRenders > 0) { failRenders -= 1; throw new Error('render failed'); }
      return { columns: [{ key: 'n', label: 'N' }], rows: [{ n }], meta: { rowCount: 1 } };
    },
    renderPdf: async () => Buffer.from('%PDF'),
  };
  const blobs = new Map<string, string>();
  const blob = { put: async (key: string, body: Uint8Array | string) => { blobs.set(key, Buffer.from(body as Uint8Array).toString('utf8')); } };
  const logger = { error: () => {}, warn: () => {}, info: () => {} };
  let tokens = 0;
  const scheduler = createReportScheduler({
    reporting, blob, schedules: store, logger, now: clock.now, newToken: () => `tok${++tokens}`,
    leaseMs: 5 * 60_000, renewEveryMs: opts.renewEveryMs ?? 0, waitPollMs: 5, sweepEveryMs: opts.sweepEveryMs ?? 0,
  });
  // Lets a test pause a change after it has read the schedule and worked out its patch.
  let pauseMutate: Promise<void> | null = null;
  let pausedNow = false;
  const takePause = async () => { if (pauseMutate) { const p = pauseMutate; pauseMutate = null; pausedNow = true; await p; pausedNow = false; } };
  const serviceStore = {
    ...store,
    // Before the fix a change read the schedule and then wrote it with update(); pausing there shows
    // a stale write. After it, the read and the write happen inside changeLocked.
    update: async (id: string, patch: any) => { await takePause(); return store.update(id, patch); },
    changeLocked: (id: string, mutate: (locked: any) => any) => store.changeLocked(id, async (locked) => {
      const patch = await mutate(locked);
      await takePause();
      return patch;
    }),
  };
  await scheduler.registerRunner(eventing as any);
  const audits: Record<string, unknown>[] = [];
  const service = createReportScheduleService({
    schedules: serviceStore as typeof store, reporting, eventing: eventing as any, scheduler,
    audit: async (actor, d) => { audits.push({ ...actor, ...d }); }, now: clock.now, logger,
  });

  const fire = (p: Payload) => handlers.get(DUE)!({ type: DUE, payload: p });
  /** Holds the next render until the returned function is called. */
  const holdNextRender = () => { let release!: () => void; holds.push(new Promise<void>((r) => { release = r; })); return () => release(); };
  const runRows = async (sid: string) => (await store.listRuns({ scheduleId: sid, limit: 50, offset: 0 })).runs;
  const settle = () => new Promise((r) => setTimeout(r, 20));
  /** Waits for a condition instead of a fixed time, so a loaded machine does not fail the test. */
  const until = async (cond: () => boolean | Promise<boolean>, ms = 5000) => {
    const end = Date.now() + ms;
    while (!(await cond())) {
      if (Date.now() > end) throw new Error('condition not met in time');
      await new Promise((r) => setTimeout(r, 5));
    }
  };
  return {
    db, store, clock, published, eventing, renders, blobs, audits, scheduler, service, fire, holdNextRender, runRows, settle, until,
    untilRenders: (n: number) => until(() => renders.length >= n),
    untilPaused: () => until(() => pausedNow),
    failNextPublish: () => { failPublishes += 1; },
    failNextRender: () => { failRenders += 1; },
    beforeNextPublish: (f: () => Promise<void>) => { beforePublish = f; },
    /** Pauses the next service change after its patch is worked out, until the returned function runs. */
    pauseNextChange: () => { let release!: () => void; pauseMutate = new Promise<void>((r) => { release = r; }); return () => release(); },
  };
}

const daily = { frequency: 'daily' as const, outputFormat: 'csv' as const };

describe('report schedule service (schedule hour plan, Task 3)', () => {
  it('add_refuses_hour_24_and_an_offset_zone_with_a_rule_error_and_writes_nothing', async () => {
    const w = await world();
    await expect(w.service.add('r1', { ...daily, runHour: 24 }, ACTOR)).rejects.toBeInstanceOf(ScheduleRuleError);
    await expect(w.service.add('r1', { ...daily, timeZone: '+03:00' }, ACTOR)).rejects.toBeInstanceOf(ScheduleRuleError);
    await expect(w.service.add('r1', { ...daily, dayOfMonth: 29 }, ACTOR)).rejects.toBeInstanceOf(ScheduleRuleError);
    expect((await w.service.list({ limit: 10, offset: 0 })).total).toBe(0);
    expect(w.published).toEqual([]);
    expect(w.audits).toEqual([]);
    await w.db.destroy();
  });

  it('add_for_an_unknown_report_throws_not_found', async () => {
    const w = await world();
    await expect(w.service.add('nope', daily, ACTOR)).rejects.toBeInstanceOf(ScheduleNotFoundError);
    expect(w.published).toEqual([]);
    await w.db.destroy();
  });

  it('add_arms_one_due_event_with_its_dueAt', async () => {
    const w = await world();
    const s = await w.service.add('r1', { ...daily, runHour: 7, timeZone: 'Africa/Maputo' }, ACTOR);
    expect(s).toMatchObject({ runHour: 7, timeZone: 'Africa/Maputo' });
    expect(s.nextDueAt?.toISOString()).toBe('2026-06-02T05:00:00.000Z');
    expect(w.published).toEqual([{ scheduleId: s.id, dueAt: '2026-06-02T05:00:00.000Z', availableAt: new Date('2026-06-02T05:00:00Z') }]);
    await w.db.destroy();
  });

  it('add_without_hour_or_zone_stores_6_and_UTC', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    expect(s).toMatchObject({ runHour: 6, timeZone: 'UTC' });
    await w.db.destroy();
  });

  it('change_of_hour_rearms_and_the_old_event_is_skipped', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    const changed = await w.service.change(s.id, { runHour: 8 }, ACTOR);
    expect(changed.nextDueAt?.toISOString()).toBe('2026-06-02T08:00:00.000Z');
    expect(w.published.map((p) => p.dueAt)).toEqual(['2026-06-02T06:00:00.000Z', '2026-06-02T08:00:00.000Z']);
    w.clock.set('2026-06-02T06:00:00Z');
    await w.fire(w.published[0]!);
    w.clock.set('2026-06-02T08:00:00Z');
    await w.fire(w.published[1]!);
    expect(await w.runRows(s.id)).toHaveLength(1);
    await w.db.destroy();
  });

  it('change_of_format_only_does_not_rearm', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    await w.service.change(s.id, { outputFormat: 'xlsx' }, ACTOR);
    expect(w.published).toHaveLength(1);
    expect((await w.store.get(s.id))?.nextDueAt?.toISOString()).toBe(s.nextDueAt?.toISOString());
    await w.db.destroy();
  });

  it('change_refuses_an_unknown_schedule_and_a_bad_zone', async () => {
    const w = await world();
    await expect(w.service.change('nope', { runHour: 3 }, ACTOR)).rejects.toBeInstanceOf(ScheduleNotFoundError);
    const s = await w.service.add('r1', daily, ACTOR);
    await expect(w.service.change(s.id, { timeZone: 'Mars/Base' }, ACTOR)).rejects.toBeInstanceOf(ScheduleRuleError);
    expect((await w.store.get(s.id))?.timeZone).toBe('UTC');
    await w.db.destroy();
  });

  it('enable_after_disable_arms_a_new_due_event', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    await w.service.change(s.id, { enabled: false }, ACTOR);
    expect(w.published).toHaveLength(1);
    w.clock.set('2026-06-03T12:00:00Z');
    const back = await w.service.change(s.id, { enabled: true }, ACTOR);
    expect(back.nextDueAt?.toISOString()).toBe('2026-06-04T06:00:00.000Z');
    expect(w.published.at(-1)?.dueAt).toBe('2026-06-04T06:00:00.000Z');
    await w.db.destroy();
  });

  it('runNow_wait_returns_its_own_run_record_even_when_another_run_finishes_first', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    const release = w.holdNextRender();
    const first = w.service.runNow(s.id, ACTOR, { wait: true });
    await w.untilRenders(1);
    const second = await w.service.runNow(s.id, ACTOR, { wait: true });
    release();
    const firstRec = await first;
    expect(firstRec.id).not.toBe(second.id);
    expect(firstRec.dueAt).toBeNull();
    expect(w.blobs.get(firstRec.objectKey!)).toContain('1');
    expect(w.blobs.get(second.objectKey!)).toContain('2');
    await w.db.destroy();
  });

  it('runNow_wait_returns_a_failed_record_instead_of_throwing', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    w.failNextRender();
    const rec = await w.service.runNow(s.id, ACTOR, { wait: true });
    expect(rec).toMatchObject({ status: 'failed', objectKey: null, errorMessage: expect.stringContaining('render failed') });
    await w.db.destroy();
  });

  it('runNow_without_wait_returns_the_run_id_at_once', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    const release = w.holdNextRender();
    const { runId } = await w.service.runNow(s.id, ACTOR);
    expect((await w.store.getRun(runId))?.status).toBe('running');
    release();
    await w.until(async () => (await w.store.getRun(runId))?.status === 'success');
    expect((await w.store.getRun(runId))?.status).toBe('success');
    await expect(w.service.runNow('nope', ACTOR)).rejects.toBeInstanceOf(ScheduleNotFoundError);
    await w.db.destroy();
  });

  it('add_with_a_failed_publish_still_saves_audits_and_returns_and_the_sweep_republishes', async () => {
    const w = await world();
    w.failNextPublish();
    const s = await w.service.add('r1', daily, ACTOR);
    expect((await w.service.list({ limit: 10, offset: 0 })).total).toBe(1);
    expect(w.audits.map((a) => a.action)).toEqual(['report.schedule.create']);
    expect(w.published).toEqual([]);
    w.clock.set('2026-06-02T06:03:00Z');
    await w.scheduler.sweep(w.eventing as any);
    expect(w.published).toEqual([{ scheduleId: s.id, dueAt: '2026-06-02T06:00:00.000Z', availableAt: new Date('2026-06-02T06:00:00Z') }]);
    await w.db.destroy();
  });

  it('change_with_a_failed_publish_still_saves_and_audits', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    w.failNextPublish();
    const changed = await w.service.change(s.id, { runHour: 8 }, ACTOR);
    expect(changed.runHour).toBe(8);
    expect(w.audits.map((a) => a.action)).toEqual(['report.schedule.create', 'report.schedule.update']);
    await w.db.destroy();
  });

  it('a_format_edit_does_not_undo_a_concurrent_hour_change', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    const release = w.pauseNextChange();
    const formatEdit = w.service.change(s.id, { outputFormat: 'xlsx' }, ACTOR); // reads hour 6, then waits
    await w.untilPaused();
    await w.service.change(s.id, { runHour: 8 }, ACTOR);
    release();
    await formatEdit;
    const after = await w.store.get(s.id);
    expect(after).toMatchObject({ runHour: 8, outputFormat: 'xlsx' });
    expect(after?.nextDueAt?.toISOString()).toBe('2026-06-02T08:00:00.000Z');
    await w.db.destroy();
  });

  it('each_change_writes_one_audit_event_with_the_actor', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    await w.service.change(s.id, { runHour: 9 }, ACTOR);
    await w.service.runNow(s.id, ACTOR, { wait: true });
    expect(await w.service.remove(s.id, ACTOR)).toBe(true);
    expect(await w.service.remove(s.id, ACTOR)).toBe(false);
    expect(w.audits.map((a) => a.action)).toEqual([
      'report.schedule.create', 'report.schedule.update', 'report.schedule.run', 'report.schedule.delete',
    ]);
    expect(w.audits.every((a) => a.actorName === 'ana' && a.entityType === 'report-schedule' && a.entityId === s.id)).toBe(true);
    await w.db.destroy();
  });
});

describe('report schedule runner (schedule hour plan, Task 3)', () => {
  it('renders_csv_stores_the_file_and_sends_from_and_to', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    w.clock.set('2026-06-02T06:00:00Z');
    await w.fire(w.published[0]!);
    const [run] = await w.runRows(s.id);
    expect(run).toMatchObject({ status: 'success', reportName: 'Report one', outputFormat: 'csv', rowCount: 1 });
    expect(run!.objectKey).toMatch(new RegExp(`^report-schedules/${s.id}/${run!.id}-tok\\d+\\.csv$`));
    expect(w.renders[0]).toMatchObject({ from: '2026-06-01', to: '2026-06-01' });
    expect((await w.store.get(s.id))?.lastRunAt).not.toBeNull();
    await w.db.destroy();
  });

  it('resolves_a_data_driven_report_id_and_sends_from_and_to', async () => {
    const w = await world();
    const s = await w.service.add('r-data', daily, ACTOR);
    w.clock.set('2026-06-02T06:00:00Z');
    await w.fire(w.published[0]!);
    expect((await w.runRows(s.id))[0]).toMatchObject({ status: 'success', reportName: 'Data report' });
    expect(w.renders[0]).toMatchObject({ from: '2026-06-01', to: '2026-06-01' });
    await w.db.destroy();
  });

  it.each(['csv', 'xlsx', 'pdf'] as const)('a_failed_render_stores_no_%s_file_and_records_a_failed_run', async (format) => {
    const w = await world();
    const s = await w.service.add('r1', { ...daily, outputFormat: format }, ACTOR);
    w.failNextRender();
    w.clock.set('2026-06-02T06:00:00Z');
    await w.fire(w.published[0]!);
    expect(w.blobs.size).toBe(0);
    expect((await w.runRows(s.id))[0]).toMatchObject({ status: 'failed', objectKey: null, errorMessage: expect.stringContaining('render failed') });
    await w.db.destroy();
  });

  it('two_events_with_the_same_dueAt_run_once', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    w.clock.set('2026-06-02T06:00:00Z');
    await Promise.all([w.fire(w.published[0]!), w.fire(w.published[0]!)]);
    expect(await w.runRows(s.id)).toHaveLength(1);
    expect(w.renders).toHaveLength(1);
    await w.db.destroy();
  });

  it('legacy_event_without_dueAt_uses_next_due_when_it_is_not_in_the_future_and_otherwise_does_nothing', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    w.clock.set('2026-06-02T05:59:00Z');
    await w.fire({ scheduleId: s.id });
    expect(await w.runRows(s.id)).toHaveLength(0);
    w.clock.set('2026-06-02T06:00:00Z');
    await w.fire({ scheduleId: s.id });
    expect(await w.runRows(s.id)).toHaveLength(1);
    await w.fire({ scheduleId: s.id });
    expect(await w.runRows(s.id)).toHaveLength(1);
    await w.db.destroy();
  });

  it('period_comes_from_dueAt_not_the_clock', async () => {
    const w = await world();
    // Midnight in Dar es Salaam is 21:00 UTC the evening before.
    const s = await w.service.add('r1', { ...daily, runHour: 0, timeZone: 'Africa/Dar_es_Salaam' }, ACTOR);
    expect(s.nextDueAt?.toISOString()).toBe('2026-06-01T21:00:00.000Z');
    w.clock.set('2026-06-01T21:30:00Z');
    await w.fire(w.published[0]!);
    expect(w.renders[0]).toMatchObject({ from: '2026-06-01', to: '2026-06-01' });
    await w.db.destroy();
  });

  it('old_schedule_runs_at_06_utc_and_rearms_at_06_utc', async () => {
    const w = await world('2026-03-10T12:00:00Z');
    const s = await w.service.add('r1', daily, ACTOR);
    expect(s.nextDueAt?.toISOString()).toBe('2026-03-11T06:00:00.000Z');
    w.clock.set('2026-03-11T06:00:00Z');
    await w.fire(w.published[0]!);
    expect(w.published.at(-1)).toMatchObject({ dueAt: '2026-03-12T06:00:00.000Z' });
    expect((await w.store.get(s.id))?.nextDueAt?.toISOString()).toBe('2026-03-12T06:00:00.000Z');
    await w.db.destroy();
  });

  it('an_edit_between_claim_and_publish_keeps_the_edited_time', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    w.clock.set('2026-06-02T06:00:00Z');
    let edited: Date | null = null;
    w.beforeNextPublish(async () => { edited = (await w.service.change(s.id, { runHour: 9 }, ACTOR)).nextDueAt; });
    await w.fire(w.published[0]!);
    expect(edited!.toISOString()).toBe('2026-06-03T09:00:00.000Z');
    expect((await w.store.get(s.id))?.nextDueAt?.toISOString()).toBe('2026-06-03T09:00:00.000Z');
    // The runner's own next event (06:00 tomorrow) is now stale and does nothing.
    const stale = w.published.find((p) => p.dueAt === '2026-06-03T06:00:00.000Z')!;
    w.clock.set('2026-06-03T06:00:00Z');
    await w.fire(stale);
    expect(await w.runRows(s.id)).toHaveLength(1);
    await w.db.destroy();
  });

  it('a_cadence_edit_that_keeps_the_next_time_is_not_overwritten_by_a_waiting_event', async () => {
    // Sunday 7 June 2026: daily and Monday-weekly both fall next at Monday 06:00.
    const w = await world('2026-06-07T10:00:00Z');
    const s = await w.service.add('r1', daily, ACTOR);
    await w.service.change(s.id, { frequency: 'weekly', dayOfWeek: 1 }, ACTOR);
    expect((await w.store.get(s.id))?.nextDueAt?.toISOString()).toBe('2026-06-08T06:00:00.000Z');
    w.clock.set('2026-06-08T06:00:00Z');
    await w.fire(w.published[0]!);
    expect((await w.store.get(s.id))?.nextDueAt?.toISOString()).toBe('2026-06-15T06:00:00.000Z');
    await w.db.destroy();
  });

  it('a_disabled_schedule_is_skipped_and_nothing_is_claimed', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    await w.service.change(s.id, { enabled: false }, ACTOR);
    w.clock.set('2026-06-02T06:00:00Z');
    await w.fire(w.published[0]!);
    expect(await w.runRows(s.id)).toHaveLength(0);
    expect((await w.store.get(s.id))?.nextDueAt?.toISOString()).toBe('2026-06-02T06:00:00.000Z');
    await w.db.destroy();
  });

  it('after_three_days_down_a_daily_schedule_runs_once_for_the_latest_missed_day', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    w.clock.set('2026-06-05T05:00:00Z');
    await w.fire(w.published[0]!);
    const runs = await w.runRows(s.id);
    expect(runs).toHaveLength(1);
    // Due 2 June; the latest scheduled time at or before now is 4 June 06:00, which covers 3 June.
    expect(w.renders[0]).toMatchObject({ from: '2026-06-03', to: '2026-06-03' });
    expect(runs[0]!.dueAt?.toISOString()).toBe('2026-06-02T06:00:00.000Z');
    await w.db.destroy();
  });

  it('recovery_at_05_00_of_a_missed_06_00_daily_keeps_today_06_00_as_next', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    w.clock.set('2026-06-05T05:00:00Z');
    await w.fire(w.published[0]!);
    expect((await w.store.get(s.id))?.nextDueAt?.toISOString()).toBe('2026-06-05T06:00:00.000Z');
    await w.db.destroy();
  });

  it('recovery_at_07_00_arms_tomorrow_06_00', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    w.clock.set('2026-06-05T07:00:00Z');
    await w.fire(w.published[0]!);
    expect(w.renders[0]).toMatchObject({ from: '2026-06-04', to: '2026-06-04' });
    expect((await w.store.get(s.id))?.nextDueAt?.toISOString()).toBe('2026-06-06T06:00:00.000Z');
    await w.db.destroy();
  });
});

describe('report schedule recovery (schedule hour plan, Task 3)', () => {
  it('sweep_reruns_an_occurrence_whose_lease_ran_out_once_and_finishes_its_row', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    w.clock.set('2026-06-02T06:00:00Z');
    w.holdNextRender(); // never released: the first worker "dies" mid-render
    void w.fire(w.published[0]!);
    await w.untilRenders(1);
    w.clock.add(6 * 60_000);
    await w.scheduler.sweep(w.eventing as any);
    await w.scheduler.sweep(w.eventing as any);
    const runs = await w.runRows(s.id);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: 'success', dueAt: new Date('2026-06-02T06:00:00Z') });
    expect(w.renders).toHaveLength(2);
    expect(w.renders[1]).toMatchObject({ from: '2026-06-01', to: '2026-06-01' });
    await w.db.destroy();
  });

  it('a_second_worker_does_not_take_a_row_whose_lease_is_being_renewed', async () => {
    const w = await world('2026-06-01T10:00:00Z', { renewEveryMs: 5 });
    const s = await w.service.add('r1', daily, ACTOR);
    w.clock.set('2026-06-02T06:00:00Z');
    const release = w.holdNextRender();
    const running = w.fire(w.published[0]!);
    await w.untilRenders(1);
    w.clock.add(4 * 60_000); // the renewal now pushes the lease to 06:09
    await w.until(async () => (await w.store.listExpired(new Date('2026-06-02T06:06:00Z'))).length === 0); // renewed past 06:06
    w.clock.add(2 * 60_000); // 06:06: past the first lease, inside the renewed one
    await w.scheduler.sweep(w.eventing as any);
    expect(w.renders).toHaveLength(1);
    release();
    await running;
    expect((await w.runRows(s.id))[0]).toMatchObject({ status: 'success' });
    await w.db.destroy();
  });

  it('the_first_attempt_cannot_finish_a_row_after_the_sweep_took_it_even_in_the_same_process', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    w.clock.set('2026-06-02T06:00:00Z');
    const release = w.holdNextRender();
    const first = w.fire(w.published[0]!);
    await w.untilRenders(1);
    w.clock.add(6 * 60_000);
    await w.scheduler.sweep(w.eventing as any); // same scheduler, same process, fresh token
    const taken = (await w.runRows(s.id))[0]!;
    release();
    await first;
    const after = (await w.runRows(s.id))[0]!;
    expect(after.objectKey).toBe(taken.objectKey);
    expect(after.objectKey).toMatch(/-tok2\.csv$/);
    await w.db.destroy();
  });

  it('a_losing_upload_that_finishes_last_does_not_change_the_downloaded_bytes', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    w.clock.set('2026-06-02T06:00:00Z');
    const release = w.holdNextRender();
    const first = w.fire(w.published[0]!);
    await w.untilRenders(1);
    w.clock.add(6 * 60_000);
    await w.scheduler.sweep(w.eventing as any);
    const winner = (await w.runRows(s.id))[0]!;
    const winnerBytes = w.blobs.get(winner.objectKey!);
    release();
    await first; // the losing attempt uploads last, under its own key
    expect(w.blobs.size).toBe(2);
    expect(w.blobs.get((await w.runRows(s.id))[0]!.objectKey!)).toBe(winnerBytes);
    await w.db.destroy();
  });

  it('a_failed_publish_still_runs_the_occurrence_and_the_sweep_republishes_once_overdue', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    w.clock.set('2026-06-02T06:00:00Z');
    w.failNextPublish();
    await w.fire(w.published[0]!);
    expect((await w.runRows(s.id))[0]).toMatchObject({ status: 'success' });
    expect(w.published).toHaveLength(1);
    expect((await w.store.get(s.id))?.nextDueAt?.toISOString()).toBe('2026-06-03T06:00:00.000Z');
    w.clock.set('2026-06-03T06:01:00Z');
    await w.scheduler.sweep(w.eventing as any);
    expect(w.published).toHaveLength(1); // not yet 2 minutes overdue
    w.clock.set('2026-06-03T06:03:00Z');
    await w.scheduler.sweep(w.eventing as any);
    expect(w.published.at(-1)).toMatchObject({ scheduleId: s.id, dueAt: '2026-06-03T06:00:00.000Z' });
    await w.db.destroy();
  });

  it('recovery_renders_with_the_params_the_run_was_claimed_with', async () => {
    const w = await world();
    const s = await w.service.add('r1', { ...daily, params: { facility: 'A' } }, ACTOR);
    w.clock.set('2026-06-02T06:00:00Z');
    w.holdNextRender();
    void w.fire(w.published[0]!);
    await w.untilRenders(1);
    await w.service.change(s.id, { params: { facility: 'B' } }, ACTOR);
    w.clock.add(6 * 60_000);
    await w.scheduler.sweep(w.eventing as any);
    expect(w.renders.map((r) => r.facility)).toEqual(['A', 'A']);
    await w.db.destroy();
  });

  it('recovery_of_a_manual_run_keeps_its_params', async () => {
    const w = await world();
    const s = await w.service.add('r1', { ...daily, params: { facility: 'A' } }, ACTOR);
    w.holdNextRender();
    await w.service.runNow(s.id, ACTOR);
    await w.untilRenders(1);
    await w.service.change(s.id, { params: { facility: 'B' } }, ACTOR);
    w.clock.add(6 * 60_000);
    await w.scheduler.sweep(w.eventing as any);
    expect(w.renders.map((r) => r.facility)).toEqual(['A', 'A']);
    await w.db.destroy();
  });

  it('runNow_wait_after_a_takeover_returns_the_finished_record_not_running', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    const releaseFirst = w.holdNextRender();
    const waiting = w.service.runNow(s.id, ACTOR, { wait: true });
    await w.untilRenders(1);
    w.clock.add(6 * 60_000);
    const releaseSecond = w.holdNextRender();
    const sweeping = w.scheduler.sweep(w.eventing as any);
    await w.untilRenders(2);
    releaseFirst(); // the first attempt loses: its finish is refused
    await w.settle();
    let settled = false;
    void waiting.then(() => { settled = true; });
    await w.settle();
    expect(settled).toBe(false);
    releaseSecond();
    await sweeping;
    expect(await waiting).toMatchObject({ status: 'success' });
    await w.db.destroy();
  });

  it('reconcile_does_not_wait_for_a_re_run_report', async () => {
    const w = await world();
    await w.service.add('r1', daily, ACTOR);
    w.clock.set('2026-06-02T06:00:00Z');
    w.holdNextRender(); // the first worker dies mid-render
    void w.fire(w.published[0]!);
    await w.untilRenders(1);
    w.clock.add(6 * 60_000);
    const releaseRerun = w.holdNextRender(); // the re-run is slow
    const outcome = await Promise.race([
      w.scheduler.reconcile(w.eventing as any).then(() => 'returned'),
      new Promise((res) => setTimeout(() => res('waited'), 200)),
    ]);
    expect(outcome).toBe('returned');
    releaseRerun();
    w.scheduler.stop();
    await w.settle();
    await w.db.destroy();
  });

  it('a_run_that_keeps_stopping_the_server_is_failed_after_two_takeovers', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    w.clock.set('2026-06-02T06:00:00Z');
    w.holdNextRender(); // attempt 1 dies
    void w.fire(w.published[0]!);
    await w.untilRenders(1);
    for (let i = 0; i < 2; i += 1) { // takeovers 1 and 2 die too
      w.clock.add(6 * 60_000);
      w.holdNextRender();
      void w.scheduler.sweep(w.eventing as any);
      await w.untilRenders(2 + i);
    }
    w.clock.add(6 * 60_000);
    await w.scheduler.sweep(w.eventing as any); // the third expiry is not tried again
    expect(w.renders).toHaveLength(3);
    expect((await w.runRows(s.id))[0]).toMatchObject({ status: 'failed', errorMessage: expect.stringContaining('stopped') });
    await w.db.destroy();
  });

  it('a_failed_publish_at_startup_still_arms_the_rest_and_starts_the_sweep', async () => {
    const w = await world('2026-06-01T10:00:00Z', { sweepEveryMs: 10 });
    const a = await w.service.add('r1', daily, ACTOR);
    const b = await w.service.add('r1', { ...daily, runHour: 7 }, ACTOR);
    w.published.length = 0;
    w.failNextPublish();
    await w.scheduler.reconcile(w.eventing as any);
    // One schedule's publish failed; the other was still armed.
    const armed = w.published.map((p) => p.scheduleId);
    expect(armed).toHaveLength(1);
    const failed = armed[0] === a.id ? b.id : a.id;
    // The sweep timer runs: once both are overdue, it re-publishes the one that failed.
    w.clock.set('2026-06-02T07:03:00Z');
    w.published.length = 0;
    await w.until(() => w.published.some((p) => p.scheduleId === failed));
    expect(w.published.map((p) => p.scheduleId)).toContain(failed);
    w.scheduler.stop();
    await w.db.destroy();
  });

  it('startup_reconcile_publishes_the_armed_time_even_when_it_is_in_the_future', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    w.published.length = 0;
    await w.scheduler.reconcile(w.eventing as any);
    expect(w.published).toEqual([{ scheduleId: s.id, dueAt: '2026-06-02T06:00:00.000Z', availableAt: new Date('2026-06-02T06:00:00Z') }]);
    w.scheduler.stop();
    await w.db.destroy();
  });

  it('reconcile_arms_a_schedule_with_no_next_due', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    await w.db.updateTable('report_schedules').set({ next_due_at: null }).where('id', '=', s.id).execute();
    await w.scheduler.reconcile(w.eventing as any);
    expect((await w.store.get(s.id))?.nextDueAt?.toISOString()).toBe('2026-06-02T06:00:00.000Z');
    w.scheduler.stop();
    await w.db.destroy();
  });

  it('two_reconciles_publish_twice_but_the_occurrence_runs_once', async () => {
    const w = await world();
    const s = await w.service.add('r1', daily, ACTOR);
    await w.scheduler.reconcile(w.eventing as any);
    await w.scheduler.reconcile(w.eventing as any);
    w.scheduler.stop();
    expect(w.published.filter((p) => p.dueAt === '2026-06-02T06:00:00.000Z')).toHaveLength(3);
    w.clock.set('2026-06-02T06:00:00Z');
    for (const p of [...w.published]) await w.fire(p);
    expect(await w.runRows(s.id)).toHaveLength(1);
    await w.db.destroy();
  });
});
