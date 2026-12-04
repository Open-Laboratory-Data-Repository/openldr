import { describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { makeMigratedDbUpTo } from './test-helpers';
import { up } from './152_report_schedule_hour';

// Schedules made before migration 152 keep firing at 06:00 UTC (schedule hour design, decision 3).
describe('152_report_schedule_hour', () => {
  it('gives_existing_schedules_hour_6_and_UTC_and_existing_runs_no_due_at', async () => {
    const db = await makeMigratedDbUpTo('151_custom_query_packs');
    await db.insertInto('report_schedules').values({
      id: 's1', report_id: 'r1', params: '{}' as never, frequency: 'daily', day_of_week: null, day_of_month: null,
      output_format: 'csv', created_by: null,
    } as never).execute();
    await db.insertInto('report_schedule_runs').values({
      id: 'run1', schedule_id: 's1', report_id: 'r1', report_name: 'R', output_format: 'csv', status: 'success',
    } as never).execute();
    await up(db);
    const s = await sql<{ run_hour: number; timezone: string }>`select run_hour, timezone from report_schedules where id = 's1'`.execute(db);
    expect(s.rows[0]).toEqual({ run_hour: 6, timezone: 'UTC' });
    const r = await sql<{ due_at: Date | null; attempt_token: string | null; lease_until: Date | null; params: unknown }>`select due_at, attempt_token, lease_until, params from report_schedule_runs where id = 'run1'`.execute(db);
    expect(r.rows[0]).toEqual({ due_at: null, attempt_token: null, lease_until: null, params: null });
    await db.destroy();
  });
});
