import { type Kysely, sql } from 'kysely';
import type { InternalSchema } from './schema/internal';

// Central management slice 2, site side: the plan this site last received from central (migration
// 148), its state, and the result it owes central. One row, id 'current'. Every state change is a
// single conditional statement, so a plan arriving mid-apply, or two approvals at once, cannot both
// win.

/** updating (slice 4): an approved OpenLDR update holds this revision across the restart. */
export type ReceivedPlanState = 'waiting' | 'applying' | 'updating' | 'applied' | 'declined' | 'failed';

export interface ReceivedPlanRow {
  revision: number;
  plan: unknown;
  receivedAt: Date;
  state: ReceivedPlanState;
  result: unknown | null;
  /** The result's own time, which an acknowledgement must name. */
  resultAt: string | null;
  resultSent: boolean;
}

export interface ReceivedPlanStore {
  get(): Promise<ReceivedPlanRow | undefined>;
  /** Stores a newer revision as waiting. Refused while an apply runs, and while a result is not yet
   *  acknowledged by central. False when it did not store it. */
  receive(revision: number, plan: unknown): Promise<boolean>;
  /** waiting or failed to applying, for this revision only. False for another state or revision. */
  startApply(revision: number): Promise<boolean>;
  /** applying to updating, for this revision only (slice 4): the OpenLDR update step has written its
   *  request and the site will restart. False for another state or revision. */
  startUpdate(revision: number): Promise<boolean>;
  /** Ends this revision with a result not yet sent to central. applied and failed only from
   *  applying or updating; declined only from waiting or failed. False when the state does not fit. */
  finish(revision: number, state: 'applied' | 'declined' | 'failed', result: unknown, resultAt: string): Promise<boolean>;
  /** Central has this result. Only the result with this revision and time is marked. */
  markResultSent(revision: number, resultAt: string): Promise<void>;
  /** An apply cut short (a restart) becomes failed with this result, so a site admin can approve it
   *  again. Only an applying revision changes. Call it only while holding the apply lock
   *  (planApplyLock in bootstrap), so a live apply in another process is never marked failed. */
  recoverInterrupted(result: unknown, resultAt: string): Promise<boolean>;
}

const ID = 'current';
const json = (v: unknown): unknown => (typeof v === 'string' ? JSON.parse(v) : v);

export function createReceivedPlanStore(db: Kysely<InternalSchema>): ReceivedPlanStore {
  return {
    async get() {
      const r = await db.selectFrom('received_plan').selectAll().where('id', '=', ID).executeTakeFirst();
      if (!r) return undefined;
      return {
        revision: Number(r.revision),
        plan: json(r.plan),
        receivedAt: r.received_at,
        state: r.state as ReceivedPlanState,
        result: r.result == null ? null : json(r.result),
        resultAt: r.result_at ?? null,
        resultSent: Boolean(r.result_sent),
      };
    },
    async receive(revision, plan) {
      const body = JSON.stringify(plan);
      // Only the site's plan worker calls receive, so a read before the first insert is safe. Every
      // later change is the conditional update below.
      const existing = await db.selectFrom('received_plan').select('id').where('id', '=', ID).executeTakeFirst();
      if (!existing) {
        await db
          .insertInto('received_plan')
          .values({ id: ID, revision, plan: body, state: 'waiting', result: null, result_sent: false })
          .execute();
        return true;
      }
      const u = await db
        .updateTable('received_plan')
        .set({ revision, plan: body, received_at: sql`now()`, state: 'waiting', result: null, result_at: null, result_sent: false })
        .where('id', '=', ID)
        .where('revision', '<', revision)
        .where('state', 'not in', ['applying', 'updating'])
        // A result central has not acknowledged stays until it has: a waiting plan has none.
        .where((eb) => eb.or([eb('state', '=', 'waiting'), eb('result_sent', '=', true)]))
        .executeTakeFirst();
      return Number(u.numUpdatedRows) > 0;
    },
    async startApply(revision) {
      const u = await db
        .updateTable('received_plan')
        .set({ state: 'applying' })
        .where('id', '=', ID)
        .where('revision', '=', revision)
        .where('state', 'in', ['waiting', 'failed'])
        .executeTakeFirst();
      return Number(u.numUpdatedRows) > 0;
    },
    async startUpdate(revision) {
      const u = await db
        .updateTable('received_plan')
        .set({ state: 'updating' })
        .where('id', '=', ID)
        .where('revision', '=', revision)
        .where('state', '=', 'applying')
        .executeTakeFirst();
      return Number(u.numUpdatedRows) > 0;
    },
    async finish(revision, state, result, resultAt) {
      const from: ReceivedPlanState[] = state === 'declined' ? ['waiting', 'failed'] : ['applying', 'updating'];
      const u = await db
        .updateTable('received_plan')
        .set({ state, result: JSON.stringify(result), result_at: resultAt, result_sent: false })
        .where('id', '=', ID)
        .where('revision', '=', revision)
        .where('state', 'in', from)
        .executeTakeFirst();
      return Number(u.numUpdatedRows) > 0;
    },
    async recoverInterrupted(result, resultAt) {
      const u = await db
        .updateTable('received_plan')
        .set({ state: 'failed', result: JSON.stringify(result), result_at: resultAt, result_sent: false })
        .where('id', '=', ID)
        .where('state', '=', 'applying')
        .executeTakeFirst();
      return Number(u.numUpdatedRows) > 0;
    },
    async markResultSent(revision, resultAt) {
      await db
        .updateTable('received_plan')
        .set({ result_sent: true })
        .where('id', '=', ID)
        .where('revision', '=', revision)
        .where('result_at', '=', resultAt)
        .execute();
    },
  };
}
