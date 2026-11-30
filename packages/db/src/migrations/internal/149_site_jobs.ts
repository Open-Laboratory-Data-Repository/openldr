import { type Kysely, sql } from 'kysely';

// Central management slice 3. Every install has all three tables, because any install can be a
// central, a site, or both.
//  - site_jobs (central): one-off user jobs IT asked one site to run, and the site's result.
//  - site_job_secrets (central): a temporary password a site sent back, sealed, until the IT user
//    who asked reads it once or 7 days pass. Its own table, so reading it is one DELETE.
//  - received_jobs (site): the jobs this site received, their state, and the result it owes
//    central, with the sealed password until central has it.
// Public schema (operational state), beside site_plans and received_plan.
export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable('site_jobs')
    .addColumn('id', 'uuid', (c) => c.primaryKey())
    .addColumn('site_id', 'text', (c) => c.notNull())
    .addColumn('kind', 'text', (c) => c.notNull())
    .addColumn('job', 'jsonb', (c) => c.notNull())
    .addColumn('requested_by_id', 'text')
    .addColumn('requested_by_name', 'text', (c) => c.notNull())
    // Who may read the job's password: 'user:<id>', or 'cli:<OS user>' for a local CLI request.
    .addColumn('requested_by_key', 'text', (c) => c.notNull())
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addColumn('state', 'text', (c) => c.notNull())
    .addColumn('result', 'jsonb')
    .addColumn('result_at', 'timestamptz')
    .execute();
  await db.schema.createIndex('site_jobs_site_state').on('site_jobs').columns(['site_id', 'state']).execute();
  await db.schema
    .createTable('site_job_secrets')
    .addColumn('job_id', 'uuid', (c) => c.primaryKey())
    .addColumn('site_id', 'text', (c) => c.notNull())
    .addColumn('secret', 'text', (c) => c.notNull())
    .addColumn('requester_key', 'text', (c) => c.notNull())
    .addColumn('until', 'timestamptz', (c) => c.notNull())
    .execute();
  await db.schema
    .createTable('received_jobs')
    .addColumn('id', 'uuid', (c) => c.primaryKey())
    .addColumn('job', 'jsonb', (c) => c.notNull())
    .addColumn('received_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addColumn('state', 'text', (c) => c.notNull())
    .addColumn('result', 'jsonb')
    .addColumn('result_at', 'text')
    .addColumn('result_sent', 'boolean', (c) => c.notNull().defaultTo(false))
    .addColumn('secret', 'text')
    .execute();
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable('received_jobs').execute();
  await db.schema.dropTable('site_job_secrets').execute();
  await db.schema.dropTable('site_jobs').execute();
}
