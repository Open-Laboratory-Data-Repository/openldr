import { type Kysely, sql } from 'kysely';
import type { InternalSchema } from './schema/internal';

// Central management slice 2, site side: the plan this site last received from central (migration
// 148), its state, and the result it owes central. One row, id 'current'. Every state change is a
// single conditional statement, so a plan arriving mid-apply, or two approvals at once, cannot both
// win.

export type ReceivedPlanState = 'waiting' | 'applying' | 'applied' | 'declined' | 'failed';

export interface ReceivedPlanRow {
  revision: number;
  plan: unknown;
  receivedAt: Date;
  state: ReceivedPlanState;
  result: unknown | null;
  resultSent: boolean;
}

export interface ReceivedPlanStore {
  get(): Promise<ReceivedPlanRow | undefined>;
  /** Stores a newer revision as waiting, unless an apply is running. False when it did not store it. */
  receive(revision: number, plan: unknown): Promise<boolean>;
  /** waiting or failed to applying, for this revision only. False for another state or revision. */
  startApply(revision: number): Promise<boolean>;
  /** Ends this revision as applied, declined or failed, with a result not yet sent to central. */
  finish(revision: number, state: 'applied' | 'declined' | 'failed', result: unknown): Promise<void>;
  markResultSent(revision: number): Promise<void>;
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
        .set({ revision, plan: body, received_at: sql`now()`, state: 'waiting', result: null, result_sent: false })
        .where('id', '=', ID)
        .where('revision', '<', revision)
        .where('state', '!=', 'applying')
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
    async finish(revision, state, result) {
      await db
        .updateTable('received_plan')
        .set({ state, result: JSON.stringify(result), result_sent: false })
        .where('id', '=', ID)
        .where('revision', '=', revision)
        .execute();
    },
    async markResultSent(revision) {
      await db.updateTable('received_plan').set({ result_sent: true }).where('id', '=', ID).where('revision', '=', revision).execute();
    },
  };
}
