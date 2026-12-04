import { type Kysely, sql } from 'kysely';

// Report schedules at a chosen hour and timezone (schedule hour design, 2026-12-04). Existing schedules
// get hour 6 and UTC, so they keep firing at 06:00 UTC until someone edits them.
//
// A scheduled run is one row per (schedule, due time): inserting it is how a due event claims the run,
// so a stale or repeated event cannot run it twice. Manual runs have no due time, and NULLs do not
// collide in a unique index. attempt_token and lease_until let a crashed run be taken over once its
// lease runs out, and stop the old attempt from finishing after that.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`alter table report_schedules add column if not exists run_hour smallint not null default 6`.execute(db);
  await sql`alter table report_schedules add column if not exists timezone text not null default 'UTC'`.execute(db);
  // PostgreSQL fills existing rows from the default; pg-mem does not. Every row existing now is a
  // schedule from before this migration, so it gets hour 6 and UTC.
  await sql`update report_schedules set run_hour = 6, timezone = 'UTC'`.execute(db);
  await sql`alter table report_schedule_runs add column if not exists due_at timestamptz`.execute(db);
  await sql`alter table report_schedule_runs add column if not exists attempt_token text`.execute(db);
  await sql`alter table report_schedule_runs add column if not exists lease_until timestamptz`.execute(db);
  // The report parameters a run was claimed with, so a takeover renders the same report.
  await sql`alter table report_schedule_runs add column if not exists params jsonb`.execute(db);
  // How many times recovery took the run over; a run that keeps stopping the server is failed, not retried forever.
  await sql`alter table report_schedule_runs add column if not exists takeovers integer not null default 0`.execute(db);
  await sql`create unique index if not exists report_schedule_runs_occurrence_uq on report_schedule_runs (schedule_id, due_at)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop index if exists report_schedule_runs_occurrence_uq`.execute(db);
  await sql`alter table report_schedule_runs drop column if exists takeovers`.execute(db);
  await sql`alter table report_schedule_runs drop column if exists params`.execute(db);
  await sql`alter table report_schedule_runs drop column if exists lease_until`.execute(db);
  await sql`alter table report_schedule_runs drop column if exists attempt_token`.execute(db);
  await sql`alter table report_schedule_runs drop column if exists due_at`.execute(db);
  await sql`alter table report_schedules drop column if exists timezone`.execute(db);
  await sql`alter table report_schedules drop column if exists run_hour`.execute(db);
}
