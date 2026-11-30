import { type Kysely, sql } from 'kysely';

// Central management slice 2. Every install has all three tables, because any install can be a
// central, a site, or both.
//  - site_plans (central): the plan IT keeps for each site. One row per site; revision goes up by
//    one on every save.
//  - site_plan_results (central): what each site last said about a revision. One row per site; an
//    older revision's result never overwrites a newer one.
//  - received_plan (site): the plan this site last received, its state and its result. One row.
// Public schema (operational state), beside sync_sites and sync_site_reports.
export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable('site_plans')
    .addColumn('site_id', 'text', (c) => c.primaryKey())
    .addColumn('revision', 'integer', (c) => c.notNull())
    .addColumn('plan', 'jsonb', (c) => c.notNull())
    .addColumn('saved_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addColumn('saved_by', 'text')
    .execute();
  await db.schema
    .createTable('site_plan_results')
    .addColumn('site_id', 'text', (c) => c.primaryKey())
    .addColumn('revision', 'integer', (c) => c.notNull())
    .addColumn('result', 'jsonb', (c) => c.notNull())
    .addColumn('received_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();
  await db.schema
    .createTable('received_plan')
    .addColumn('id', 'text', (c) => c.primaryKey())
    .addColumn('revision', 'integer', (c) => c.notNull())
    .addColumn('plan', 'jsonb', (c) => c.notNull())
    .addColumn('received_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addColumn('state', 'text', (c) => c.notNull())
    .addColumn('result', 'jsonb')
    // The result's own time: an acknowledgement names it, so a late one for an earlier result
    // cannot mark a newer result of the same revision as sent.
    .addColumn('result_at', 'text')
    .addColumn('result_sent', 'boolean', (c) => c.notNull().defaultTo(false))
    .execute();
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable('received_plan').execute();
  await db.schema.dropTable('site_plan_results').execute();
  await db.schema.dropTable('site_plans').execute();
}
