import { describe, it, expect } from 'vitest';
import { makeMigratedDb } from './migrations/internal/test-helpers';
import { createReportScheduleStore } from './report-schedule-store';

describe('report schedule store', () => {
  it('CRUD + next-due/markRun + runs', async () => {
    const db = await makeMigratedDb();
    const store = createReportScheduleStore(db);

    await store.create({
      id: 's1', reportId: 'amr-resistance', params: { facility: 'F1' },
      frequency: 'weekly', dayOfWeek: 1, dayOfMonth: null,
      outputFormat: 'pdf', createdBy: 'u1', nextDueAt: new Date('2026-03-16T06:00:00Z'), runHour: 6, timeZone: 'UTC',
    });
    expect((await store.get('s1'))?.reportId).toBe('amr-resistance');
    expect((await store.list({ reportId: 'amr-resistance' })).map((s) => s.id)).toEqual(['s1']);
    const paged = await store.listPaged({ reportId: 'amr-resistance', limit: 10, offset: 0 });
    expect(paged.total).toBe(1);
    expect(paged.schedules.map((s) => s.id)).toEqual(['s1']);
    expect((await store.get('s1'))?.params).toEqual({ facility: 'F1' });

    await store.update('s1', { enabled: false, outputFormat: 'csv' });
    expect((await store.get('s1'))?.enabled).toBe(false);
    expect((await store.get('s1'))?.outputFormat).toBe('csv');

    await store.setNextDue('s1', new Date('2026-03-23T06:00:00Z'));
    await store.markRun('s1', new Date('2026-03-16T06:05:00Z'));
    const s = await store.get('s1');
    expect(s?.lastRunAt?.toISOString()).toBe('2026-03-16T06:05:00.000Z');

    await store.recordRun({
      id: 'run1', scheduleId: 's1', reportId: 'amr-resistance', reportName: 'AMR',
      runAt: new Date('2026-03-16T06:05:00Z'), periodStart: new Date('2026-03-09T00:00:00Z'),
      periodEnd: new Date('2026-03-15T23:59:59Z'), outputFormat: 'csv',
      objectKey: 'report-schedules/s1/run1.csv', byteSize: 42, rowCount: 3,
      status: 'success', errorMessage: null,
    });
    const runs = await store.listRuns({ scheduleId: 's1', limit: 10, offset: 0 });
    expect(runs.total).toBe(1);
    expect(runs.runs[0]!.objectKey).toBe('report-schedules/s1/run1.csv');
    expect((await store.getRun('run1'))?.status).toBe('success');

    await store.remove('s1');
    expect(await store.get('s1')).toBeNull();
    await db.destroy();
  });
});

describe('report schedule store: hour, timezone, occurrences and leases (schedule hour plan, Task 2)', () => {
  const DUE = new Date('2026-06-02T05:00:00Z');
  const NEXT = new Date('2026-06-03T05:00:00Z');
  const lease = (token: string, until = new Date('2026-06-02T05:05:00Z')) => ({ token, until });

  async function world() {
    const db = await makeMigratedDb();
    const store = createReportScheduleStore(db);
    await store.create({
      id: 's1', reportId: 'r1', params: {}, frequency: 'daily', dayOfWeek: null, dayOfMonth: null,
      outputFormat: 'csv', createdBy: null, nextDueAt: DUE, runHour: 7, timeZone: 'Africa/Maputo',
    });
    const plan = () => ({
      next: NEXT,
      run: {
        id: 'run1', scheduleId: 's1', reportId: 'r1', reportName: 'R', runAt: DUE, outputFormat: 'csv', params: { facility: 'F1' },
        periodStart: new Date('2026-06-01T00:00:00Z'), periodEnd: new Date('2026-06-01T23:59:59.999Z'),
      },
    });
    return { db, store, plan };
  }
  const ok = { status: 'success' as const, objectKey: 'k-a', byteSize: 3, rowCount: 1, errorMessage: null };

  it('round_trip_run_hour_and_time_zone', async () => {
    const { db, store } = await world();
    expect(await store.get('s1')).toMatchObject({ runHour: 7, timeZone: 'Africa/Maputo' });
    await store.update('s1', { runHour: 23, timeZone: 'Europe/Lisbon' });
    expect(await store.get('s1')).toMatchObject({ runHour: 23, timeZone: 'Europe/Lisbon' });
    await db.destroy();
  });

  it('claimOccurrence_inserts_a_running_row_and_moves_next_due', async () => {
    const { db, store, plan } = await world();
    const won = await store.claimOccurrence('s1', DUE, plan, lease('t1'));
    expect(won?.next.toISOString()).toBe(NEXT.toISOString());
    expect((await store.get('s1'))?.nextDueAt?.toISOString()).toBe(NEXT.toISOString());
    expect(await store.getRun('run1')).toMatchObject({ status: 'running', dueAt: DUE });
    await db.destroy();
  });

  it('claimOccurrence_twice_for_one_dueAt_returns_null_the_second_time', async () => {
    const { db, store, plan } = await world();
    expect(await store.claimOccurrence('s1', DUE, plan, lease('t1'))).not.toBeNull();
    // Put the armed time back, as a second event racing the first would see it, with another run id.
    await store.setNextDue('s1', DUE);
    const again = () => ({ ...plan(), run: { ...plan().run, id: 'run2' } });
    expect(await store.claimOccurrence('s1', DUE, again, lease('t2'))).toBeNull();
    expect(await store.getRun('run2')).toBeNull();
    expect((await store.get('s1'))?.nextDueAt?.toISOString()).toBe(DUE.toISOString());
    await db.destroy();
  });

  it('claimOccurrence_refuses_when_next_due_differs_or_the_schedule_is_disabled', async () => {
    const { db, store, plan } = await world();
    expect(await store.claimOccurrence('s1', new Date('2026-06-02T04:00:00Z'), plan, lease('t1'))).toBeNull();
    await store.update('s1', { enabled: false });
    expect(await store.claimOccurrence('s1', DUE, plan, lease('t1'))).toBeNull();
    expect(await store.getRun('run1')).toBeNull();
    expect((await store.get('s1'))?.nextDueAt?.toISOString()).toBe(DUE.toISOString());
    await db.destroy();
  });

  it('claimOccurrence_plans_from_the_locked_row', async () => {
    const { db, store, plan } = await world();
    // A cadence edit that keeps next_due_at: the plan must see the edited row, not a stale copy.
    await store.update('s1', { frequency: 'weekly', dayOfWeek: 1 });
    let seen: unknown;
    await store.claimOccurrence('s1', DUE, (locked) => { seen = locked; return plan(); }, lease('t1'));
    expect(seen).toMatchObject({ frequency: 'weekly', dayOfWeek: 1, runHour: 7, timeZone: 'Africa/Maputo' });
    await db.destroy();
  });

  it('finishRun_with_a_stale_token_returns_null_and_changes_nothing', async () => {
    const { db, store, plan } = await world();
    await store.claimOccurrence('s1', DUE, plan, lease('t1'));
    expect(await store.finishRun('run1', 'stale', ok)).toBeNull();
    expect(await store.getRun('run1')).toMatchObject({ status: 'running', objectKey: null });
    expect(await store.finishRun('run1', 't1', ok)).toMatchObject({ status: 'success', objectKey: 'k-a' });
    // A finished row cannot be finished again, even with the right token.
    expect(await store.finishRun('run1', 't1', { ...ok, objectKey: 'k-b' })).toBeNull();
    expect((await store.getRun('run1'))?.objectKey).toBe('k-a');
    await db.destroy();
  });

  it('renewLease_with_a_stale_token_returns_false', async () => {
    const { db, store, plan } = await world();
    await store.claimOccurrence('s1', DUE, plan, lease('t1'));
    expect(await store.renewLease('run1', 'stale', new Date('2026-06-02T05:10:00Z'))).toBe(false);
    expect(await store.renewLease('run1', 't1', new Date('2026-06-02T05:10:00Z'))).toBe(true);
    await db.destroy();
  });

  it('listExpired_returns_only_running_rows_past_their_lease', async () => {
    const { db, store, plan } = await world();
    await store.claimOccurrence('s1', DUE, plan, lease('t1', new Date('2026-06-02T05:05:00Z')));
    expect(await store.listExpired(new Date('2026-06-02T05:04:00Z'))).toEqual([]);
    const expired = await store.listExpired(new Date('2026-06-02T05:06:00Z'));
    expect(expired.map((r) => r.id)).toEqual(['run1']);
    // Recovery needs the token it takes over from (Codex review of Task 2).
    expect(expired[0]).toMatchObject({ attemptToken: 't1', leaseUntil: new Date('2026-06-02T05:05:00Z') });
    await store.finishRun('run1', 't1', ok);
    expect(await store.listExpired(new Date('2026-06-02T05:06:00Z'))).toEqual([]);
    await db.destroy();
  });

  it('retakeExpired_wins_once', async () => {
    const { db, store, plan } = await world();
    const now = new Date('2026-06-02T05:06:00Z');
    await store.claimOccurrence('s1', DUE, plan, lease('t1'));
    expect(await store.retakeExpired('run1', 't1', now, lease('t2', new Date('2026-06-02T05:15:00Z')))).toBe(true);
    expect(await store.retakeExpired('run1', 't1', now, lease('t3', new Date('2026-06-02T05:15:00Z')))).toBe(false);
    expect(await store.finishRun('run1', 't1', ok)).toBeNull();
    expect(await store.finishRun('run1', 't2', ok)).toMatchObject({ status: 'success' });
    await db.destroy();
  });

  it('retakeExpired_refuses_a_lease_renewed_after_it_was_listed', async () => {
    const { db, store, plan } = await world();
    const now = new Date('2026-06-02T05:06:00Z');
    await store.claimOccurrence('s1', DUE, plan, lease('t1', new Date('2026-06-02T05:05:00Z')));
    const [seen] = await store.listExpired(now);
    // The owner renews between the list and the takeover.
    expect(await store.renewLease('run1', 't1', new Date('2026-06-02T05:11:00Z'))).toBe(true);
    expect(await store.retakeExpired('run1', seen!.attemptToken, now, lease('t2', new Date('2026-06-02T05:16:00Z')))).toBe(false);
    expect(await store.finishRun('run1', 't1', ok)).toMatchObject({ status: 'success' });
    await db.destroy();
  });

  it('startManualRun_writes_a_running_row_without_a_due_time', async () => {
    const { db, store, plan } = await world();
    await store.startManualRun({ ...plan().run, id: 'm1' }, lease('tm'));
    await store.startManualRun({ ...plan().run, id: 'm2' }, lease('tm2'));
    expect(await store.getRun('m1')).toMatchObject({ status: 'running', dueAt: null });
    expect(await store.getRun('m2')).toMatchObject({ status: 'running', dueAt: null });
    await db.destroy();
  });

  it('changeLocked_writes_only_the_named_fields_and_returns_before_and_after', async () => {
    const { db, store } = await world();
    const done = await store.changeLocked('s1', (locked) => ({ runHour: locked.runHour + 1 }));
    expect(done?.before).toMatchObject({ runHour: 7, timeZone: 'Africa/Maputo' });
    expect(done?.after).toMatchObject({ runHour: 8, timeZone: 'Africa/Maputo', outputFormat: 'csv' });
    expect(await store.changeLocked('nope', () => ({ runHour: 1 }))).toBeNull();
    await expect(store.changeLocked('s1', () => { throw new Error('refused'); })).rejects.toThrow('refused');
    expect((await store.get('s1'))?.runHour).toBe(8);
    await db.destroy();
  });

  it('listExpired_returns_the_claimed_params', async () => {
    const { db, store, plan } = await world();
    await store.claimOccurrence('s1', DUE, plan, lease('t1', new Date('2026-06-02T05:05:00Z')));
    const [row] = await store.listExpired(new Date('2026-06-02T05:06:00Z'));
    expect(row?.params).toEqual({ facility: 'F1' });
    await db.destroy();
  });

  it('listPaged_orders_ties_by_id_so_pages_never_repeat_or_skip', async () => {
    const { db, store } = await world();
    for (const id of ['s4', 's2', 's3']) {
      await store.create({ id, reportId: 'r1', params: {}, frequency: 'daily', dayOfWeek: null, dayOfMonth: null, outputFormat: 'csv', createdBy: null, nextDueAt: DUE, runHour: 6, timeZone: 'UTC' });
    }
    await db.updateTable('report_schedules').set({ created_at: new Date('2026-06-01T00:00:00Z') }).execute();
    const pages = [];
    for (let offset = 0; offset < 4; offset += 2) pages.push(...(await store.listPaged({ limit: 2, offset })).schedules.map((s) => s.id));
    expect(pages).toEqual(['s1', 's2', 's3', 's4']);
    await db.destroy();
  });

  it('listOverdue_returns_enabled_schedules_due_before', async () => {
    const { db, store } = await world();
    expect((await store.listOverdue(new Date('2026-06-02T06:00:00Z'))).map((s) => s.id)).toEqual(['s1']);
    expect(await store.listOverdue(new Date('2026-06-02T04:00:00Z'))).toEqual([]);
    await store.update('s1', { enabled: false });
    expect(await store.listOverdue(new Date('2026-06-02T06:00:00Z'))).toEqual([]);
    await db.destroy();
  });
});
