import { type Kysely, sql } from 'kysely';
import type { InternalSchema } from './schema/internal';

// Central management slice 3, central side: the user jobs IT asked each site to run (migration 149),
// each site's result, and a temporary password a site sent back. The job and the result are
// `unknown` here because @openldr/db does not depend on @openldr/sync; bootstrap parses them.
// A password lives in site_job_secrets, sealed, so taking it is one DELETE: two readers cannot
// both get it.

export type SiteJobState = 'waiting' | 'done' | 'declined' | 'failed';

export interface SiteJobRow {
  id: string;
  siteId: string;
  kind: string;
  job: unknown;
  requestedById: string | null;
  requestedByName: string;
  /** Who may read the password: 'user:<id>' or 'cli:<OS user>'. */
  requestedByKey: string;
  createdAt: Date;
  state: SiteJobState;
  result: unknown | null;
  resultAt: Date | null;
  /** A sealed password waits to be read. Never the password itself. */
  passwordWaiting: boolean;
}

export interface SiteJobStore {
  /** Adds the job unless the site already has `max` waiting. One site at a time: the site's
   *  sync_sites row is locked, and its status read, for the count and the insert. 'unavailable'
   *  when the site is not enrolled or not active, 'full' when there is no room. */
  addIfRoom(siteId: string, job: { id: string; kind: string }, by: { id: string | null; name: string; key: string }, max: number): Promise<'added' | 'full' | 'unavailable'>;
  openCount(siteId: string): Promise<number>;
  /** The site's waiting jobs, oldest first. */
  listOpen(siteId: string): Promise<unknown[]>;
  list(siteId: string, page: { offset: number; limit: number }): Promise<{ rows: SiteJobRow[]; total: number }>;
  get(siteId: string, jobId: string): Promise<SiteJobRow | undefined>;
  /** The first result for a job wins. A sealed password is kept with it, until `until`. */
  putResult(siteId: string, jobId: string, result: unknown, outcome: 'done' | 'declined' | 'failed', sealedSecret: string | null, until: Date | null): Promise<'stored' | 'already' | 'unknown'>;
  /** Hands back the sealed password and deletes it, in one statement, only for this requester and
   *  only before its deadline. Null otherwise; a refused request deletes nothing. */
  takeSecret(siteId: string, jobId: string, requesterKey: string, now: Date): Promise<string | null>;
  /** Opens the password first and only then deletes it: if `open` throws, nothing was touched and
   *  the password stays. The delete still names the requester, the deadline and the sealed value,
   *  so of two readers only one gets a row back. Null when there is none to take. */
  claimSecret<T>(siteId: string, jobId: string, requesterKey: string, now: Date, open: (sealed: string) => T): Promise<T | null>;
  deleteExpiredSecrets(now: Date): Promise<number>;
}

const json = (v: unknown): unknown => (typeof v === 'string' ? JSON.parse(v) : v);

export function createSiteJobStore(db: Kysely<InternalSchema>): SiteJobStore {
  const rows = (siteId: string) => db
    .selectFrom('site_jobs')
    .leftJoin('site_job_secrets', 'site_job_secrets.job_id', 'site_jobs.id')
    .select([
      'site_jobs.id', 'site_jobs.site_id', 'site_jobs.kind', 'site_jobs.job', 'site_jobs.requested_by_id',
      'site_jobs.requested_by_name', 'site_jobs.requested_by_key', 'site_jobs.created_at', 'site_jobs.state', 'site_jobs.result', 'site_jobs.result_at',
      'site_job_secrets.job_id as secret_job',
    ])
    .where('site_jobs.site_id', '=', siteId);
  type Raw = Awaited<ReturnType<ReturnType<typeof rows>['execute']>>[number];
  const toRow = (r: Raw): SiteJobRow => ({
    id: r.id,
    siteId: r.site_id,
    kind: r.kind,
    job: json(r.job),
    requestedById: r.requested_by_id,
    requestedByName: r.requested_by_name,
    requestedByKey: r.requested_by_key,
    createdAt: r.created_at,
    state: r.state as SiteJobState,
    result: r.result == null ? null : json(r.result),
    resultAt: r.result_at,
    passwordWaiting: r.secret_job != null,
  });

  return {
    async addIfRoom(siteId, job, by, max) {
      return db.transaction().execute(async (trx) => {
        // Two adds for one site wait here for each other, so the count below is not stale.
        const site = await trx.selectFrom('sync_sites').select('status').where('site_id', '=', siteId).forUpdate().executeTakeFirst();
        // Read under the lock, so a revoke that lands first is seen here.
        if (!site || site.status !== 'active') return 'unavailable';
        const r = await trx.selectFrom('site_jobs').select((eb) => eb.fn.countAll<number>().as('n'))
          .where('site_id', '=', siteId).where('state', '=', 'waiting').executeTakeFirst();
        if (Number(r?.n ?? 0) >= max) return 'full';
        await trx.insertInto('site_jobs').values({
          id: job.id, site_id: siteId, kind: job.kind, job: JSON.stringify(job),
          requested_by_id: by.id, requested_by_name: by.name, requested_by_key: by.key, state: 'waiting', result: null, result_at: null,
        }).execute();
        return 'added';
      });
    },
    async openCount(siteId) {
      const r = await db.selectFrom('site_jobs').select((eb) => eb.fn.countAll<number>().as('n'))
        .where('site_id', '=', siteId).where('state', '=', 'waiting').executeTakeFirst();
      return Number(r?.n ?? 0);
    },
    async listOpen(siteId) {
      const r = await db.selectFrom('site_jobs').select(['job']).where('site_id', '=', siteId).where('state', '=', 'waiting')
        .orderBy('created_at').orderBy('id').execute();
      return r.map((x) => json(x.job));
    },
    async list(siteId, page) {
      // Newest first, with the id as a tiebreaker so paging is stable on real Postgres.
      const r = await rows(siteId).orderBy('site_jobs.created_at', 'desc').orderBy('site_jobs.id')
        .offset(page.offset).limit(page.limit).execute();
      const t = await db.selectFrom('site_jobs').select((eb) => eb.fn.countAll<number>().as('n')).where('site_id', '=', siteId).executeTakeFirst();
      return { rows: r.map(toRow), total: Number(t?.n ?? 0) };
    },
    async get(siteId, jobId) {
      const r = await rows(siteId).where('site_jobs.id', '=', jobId).executeTakeFirst();
      return r ? toRow(r) : undefined;
    },
    async putResult(siteId, jobId, result, outcome, sealedSecret, until) {
      return db.transaction().execute(async (trx) => {
        const u = await trx.updateTable('site_jobs')
          .set({ state: outcome, result: JSON.stringify(result), result_at: sql`now()` })
          .where('id', '=', jobId).where('site_id', '=', siteId).where('state', '=', 'waiting')
          .executeTakeFirst();
        if (Number(u.numUpdatedRows) === 0) {
          const exists = await trx.selectFrom('site_jobs').select('id').where('id', '=', jobId).where('site_id', '=', siteId).executeTakeFirst();
          return exists ? 'already' : 'unknown';
        }
        if (sealedSecret !== null && until !== null) {
          const j = await trx.selectFrom('site_jobs').select('requested_by_key').where('id', '=', jobId).executeTakeFirstOrThrow();
          await trx.insertInto('site_job_secrets')
            .values({ job_id: jobId, site_id: siteId, secret: sealedSecret, requester_key: j.requested_by_key, until }).execute();
        }
        return 'stored';
      });
    },
    async takeSecret(siteId, jobId, requesterKey, now) {
      const r = await db.deleteFrom('site_job_secrets')
        .where('job_id', '=', jobId).where('site_id', '=', siteId)
        .where('requester_key', '=', requesterKey).where('until', '>', now)
        .returning('secret').executeTakeFirst();
      return r?.secret ?? null;
    },
    async claimSecret(siteId, jobId, requesterKey, now, open) {
      const found = await db.selectFrom('site_job_secrets').select('secret')
        .where('job_id', '=', jobId).where('site_id', '=', siteId)
        .where('requester_key', '=', requesterKey).where('until', '>', now)
        .executeTakeFirst();
      if (!found) return null;
      const value = open(found.secret);
      const r = await db.deleteFrom('site_job_secrets')
        .where('job_id', '=', jobId).where('site_id', '=', siteId)
        .where('requester_key', '=', requesterKey).where('until', '>', now).where('secret', '=', found.secret)
        .returning('job_id').executeTakeFirst();
      return r ? value : null;
    },
    async deleteExpiredSecrets(now) {
      const r = await db.deleteFrom('site_job_secrets').where('until', '<', now).executeTakeFirst();
      return Number(r.numDeletedRows);
    },
  };
}
