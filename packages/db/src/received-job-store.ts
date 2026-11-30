import type { Kysely } from 'kysely';
import type { InternalSchema } from './schema/internal';

// Central management slice 3, site side: the user jobs this site received from central (migration
// 149), each one's state, and the result it owes central. A temporary password is kept sealed in
// `secret` only until central acknowledges the result, then cleared. Every state change is one
// conditional statement, so two approvals of one job cannot both run it.

export type ReceivedJobState = 'waiting' | 'running' | 'done' | 'declined' | 'failed';

export interface ReceivedJobRow {
  id: string;
  job: unknown;
  receivedAt: Date;
  state: ReceivedJobState;
  result: unknown | null;
  resultAt: string | null;
  resultSent: boolean;
  /** Sealed. Only the result sender reads it. */
  secret: string | null;
}

export interface ReceivedJobStore {
  /** Inserts the jobs not seen before, as waiting. Never touches one it has. Returns the new ids. */
  receive(jobs: { id: string }[]): Promise<string[]>;
  list(): Promise<ReceivedJobRow[]>;
  get(id: string): Promise<ReceivedJobRow | undefined>;
  /** waiting to running. False for any other state. */
  start(id: string): Promise<boolean>;
  /** done and failed only from running; declined only from waiting. */
  finish(id: string, state: 'done' | 'failed' | 'declined', result: unknown, resultAt: string, sealedSecret: string | null): Promise<boolean>;
  /** Finished jobs whose result central has not acknowledged. */
  unsent(): Promise<ReceivedJobRow[]>;
  /** Central has this result: mark it sent and clear the sealed password. */
  markSent(id: string, resultAt: string): Promise<void>;
  /** A job cut short (a restart) becomes failed with this result. Returns how many. */
  recoverInterrupted(result: unknown, resultAt: string): Promise<number>;
}

const json = (v: unknown): unknown => (typeof v === 'string' ? JSON.parse(v) : v);

type Raw = { id: string; job: unknown; received_at: Date; state: string; result: unknown; result_at: string | null; result_sent: boolean; secret: string | null };
const toRow = (r: Raw): ReceivedJobRow => ({
  id: r.id,
  job: json(r.job),
  receivedAt: r.received_at,
  state: r.state as ReceivedJobState,
  result: r.result == null ? null : json(r.result),
  resultAt: r.result_at ?? null,
  resultSent: Boolean(r.result_sent),
  secret: r.secret ?? null,
});

export function createReceivedJobStore(db: Kysely<InternalSchema>): ReceivedJobStore {
  return {
    async receive(jobs) {
      if (jobs.length === 0) return [];
      // Only the site's job worker calls receive, so reading which ids exist first is safe. The
      // insert still ignores a conflict, so a second writer cannot fail it.
      const have = new Set((await db.selectFrom('received_jobs').select('id').where('id', 'in', jobs.map((j) => j.id)).execute()).map((r) => r.id));
      const added: string[] = [];
      for (const j of jobs) {
        if (have.has(j.id) || added.includes(j.id)) continue;
        await db.insertInto('received_jobs')
          .values({ id: j.id, job: JSON.stringify(j), state: 'waiting', result: null, result_at: null, result_sent: false, secret: null })
          .onConflict((oc) => oc.column('id').doNothing())
          .execute();
        added.push(j.id);
      }
      return added;
    },
    async list() {
      const r = await db.selectFrom('received_jobs').selectAll().orderBy('received_at').orderBy('id').execute();
      return r.map((x) => toRow(x as unknown as Raw));
    },
    async get(id) {
      const r = await db.selectFrom('received_jobs').selectAll().where('id', '=', id).executeTakeFirst();
      return r ? toRow(r as unknown as Raw) : undefined;
    },
    async start(id) {
      const u = await db.updateTable('received_jobs').set({ state: 'running' }).where('id', '=', id).where('state', '=', 'waiting').executeTakeFirst();
      return Number(u.numUpdatedRows) > 0;
    },
    async finish(id, state, result, resultAt, sealedSecret) {
      const from = state === 'declined' ? 'waiting' : 'running';
      const u = await db.updateTable('received_jobs')
        .set({ state, result: JSON.stringify(result), result_at: resultAt, result_sent: false, secret: sealedSecret })
        .where('id', '=', id).where('state', '=', from)
        .executeTakeFirst();
      return Number(u.numUpdatedRows) > 0;
    },
    async unsent() {
      const r = await db.selectFrom('received_jobs').selectAll()
        .where('state', 'in', ['done', 'declined', 'failed']).where('result_sent', '=', false)
        .orderBy('received_at').orderBy('id').execute();
      return r.map((x) => toRow(x as unknown as Raw));
    },
    async markSent(id, resultAt) {
      await db.updateTable('received_jobs').set({ result_sent: true, secret: null })
        .where('id', '=', id).where('result_at', '=', resultAt).execute();
    },
    async recoverInterrupted(result, resultAt) {
      const u = await db.updateTable('received_jobs')
        .set({ state: 'failed', result: JSON.stringify(result), result_at: resultAt, result_sent: false, secret: null })
        .where('state', '=', 'running')
        .executeTakeFirst();
      return Number(u.numUpdatedRows);
    },
  };
}
