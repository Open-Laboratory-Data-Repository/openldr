import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { createReportScheduleStore } from './report-schedule-store';

// claimOccurrence relies on a row lock, a unique key and a rollback. pg-mem shows none of them, so they
// are proved here on real PostgreSQL. Two stores with their own pools stand for two server processes.
// FHIR_SAVE_TEST_DATABASE_URL points at a server's maintenance database, as for the other live tests.
const url = process.env.FHIR_SAVE_TEST_DATABASE_URL;

describe.skipIf(!url)('report schedule occurrence claim, on real PostgreSQL', () => {
  let admin: pg.Client;
  const dbs: Kysely<any>[] = [];
  const dbName = `report_sched_${randomUUID().replaceAll('-', '')}`;
  const DUE = new Date('2026-06-02T05:00:00Z');
  const NEXT = new Date('2026-06-03T05:00:00Z');

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query(`create database ${dbName}`);
    const target = new URL(url!);
    target.pathname = `/${dbName}`;
    for (let i = 0; i < 2; i++) dbs.push(new Kysely<any>({ dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: target.toString(), max: 5 }) }) }));
    // The two tables as migrations 026 and 152 leave them.
    await sql`create table report_schedules (id text primary key, report_id text not null, params jsonb not null default '{}',
      frequency text not null, day_of_week integer, day_of_month integer, output_format text not null,
      enabled boolean not null default true, last_run_at timestamptz, next_due_at timestamptz, created_by text,
      created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
      run_hour smallint not null default 6, timezone text not null default 'UTC')`.execute(dbs[0]!);
    await sql`create table report_schedule_runs (id text primary key, schedule_id text not null, report_id text not null,
      report_name text not null, run_at timestamptz not null default now(), period_start timestamptz, period_end timestamptz,
      output_format text not null, object_key text, byte_size integer, row_count integer, status text not null,
      error_message text, created_at timestamptz not null default now(), due_at timestamptz, attempt_token text,
      lease_until timestamptz, params jsonb, takeovers integer not null default 0)`.execute(dbs[0]!);
    await sql`create unique index report_schedule_runs_occurrence_uq on report_schedule_runs (schedule_id, due_at)`.execute(dbs[0]!);
  });

  afterAll(async () => {
    for (const db of dbs) await db.destroy();
    await admin?.query(`drop database if exists ${dbName} with (force)`);
    await admin?.end();
  });

  async function schedule(id: string) {
    await createReportScheduleStore(dbs[0]!).create({
      id, reportId: 'r1', params: {}, frequency: 'daily', dayOfWeek: null, dayOfMonth: null,
      outputFormat: 'csv', createdBy: null, nextDueAt: DUE, runHour: 7, timeZone: 'Africa/Maputo',
    });
  }
  const plan = (sid: string, runId: string) => () => ({
    next: NEXT,
    run: { id: runId, scheduleId: sid, reportId: 'r1', reportName: 'R', runAt: DUE, outputFormat: 'csv', params: {},
      periodStart: new Date('2026-06-01T00:00:00Z'), periodEnd: new Date('2026-06-01T23:59:59.999Z') },
  });
  const lease = (token: string) => ({ token, until: new Date(Date.now() + 300_000) });

  it('two_concurrent_claimOccurrence_for_one_dueAt_one_wins', async () => {
    await schedule('s-race');
    const [a, b] = dbs.map((db) => createReportScheduleStore(db));
    const results = await Promise.all([
      a!.claimOccurrence('s-race', DUE, plan('s-race', 'ra'), lease('ta')),
      b!.claimOccurrence('s-race', DUE, plan('s-race', 'rb'), lease('tb')),
    ]);
    expect(results.filter((r) => r !== null)).toHaveLength(1);
    const runs = await sql<{ id: string }>`select id from report_schedule_runs where schedule_id = 's-race'`.execute(dbs[0]!);
    expect(runs.rows).toHaveLength(1);
    const s = await createReportScheduleStore(dbs[0]!).get('s-race');
    expect(s?.nextDueAt?.toISOString()).toBe(NEXT.toISOString());
  });

  it('a_second_changeLocked_waits_for_the_first_and_reads_its_write', async () => {
    await schedule('s-edit');
    const [a, b] = dbs.map((db) => createReportScheduleStore(db));
    let releaseA!: () => void;
    const gate = new Promise<void>((r) => { releaseA = r; });
    let aRead = false;
    const first = a!.changeLocked('s-edit', async () => { aRead = true; await gate; return { runHour: 8 }; });
    while (!aRead) await new Promise((r) => setTimeout(r, 5));
    let seenByB: number | null = null;
    const second = b!.changeLocked('s-edit', (locked) => { seenByB = locked.runHour; return { outputFormat: 'xlsx' }; });
    await new Promise((r) => setTimeout(r, 100));
    expect(seenByB).toBeNull(); // B is blocked on A's row lock
    releaseA();
    await Promise.all([first, second]);
    expect(seenByB).toBe(8);
    expect(await createReportScheduleStore(dbs[0]!).get('s-edit')).toMatchObject({ runHour: 8, outputFormat: 'xlsx' });
  });

  it('a_failure_inside_the_claim_leaves_next_due_and_the_runs_unchanged', async () => {
    await schedule('s-fail');
    const store = createReportScheduleStore(dbs[0]!);
    // The run row conflicts with an id already taken, so the insert fails after the lock and the read.
    await sql`insert into report_schedule_runs (id, schedule_id, report_id, report_name, output_format, status) values ('taken', 'other', 'r1', 'R', 'csv', 'success')`.execute(dbs[0]!);
    await expect(store.claimOccurrence('s-fail', DUE, plan('s-fail', 'taken'), lease('tf'))).rejects.toThrow();
    expect((await store.get('s-fail'))?.nextDueAt?.toISOString()).toBe(DUE.toISOString());
    const runs = await sql<{ id: string }>`select id from report_schedule_runs where schedule_id = 's-fail'`.execute(dbs[0]!);
    expect(runs.rows).toHaveLength(0);
  });
});
