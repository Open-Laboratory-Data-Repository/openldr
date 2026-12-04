import type { Kysely } from 'kysely';
import type { InternalSchema } from './schema/internal';

/** A dataset a content pack defines, or one a saved query owns: one SELECT whose result CE keeps as
 *  the warehouse table `dataset.<name>`. The fields from `builtAtSeq` on describe its last build
 *  that worked. */
export interface WarehouseDataset {
  name: string;
  /** The pack's id, without its version, so a new version of the pack replaces its own datasets.
   *  Null for a dataset a saved query owns. */
  ownerPack: string | null;
  /** The saved query that owns it. Null for a pack dataset. */
  sourceQueryId: string | null;
  /** A delete is dropping its table. A build treats it as gone. */
  deleting: boolean;
  sql: string;
  /** Each entry is the columns of one plain index. */
  indexes: string[][];
  /** Where the pack listed it. Datasets build in this order, so one can read another before it. */
  position: number;
  /** The newest change number the warehouse held when the last build started. Null before a build. */
  builtAtSeq: number | null;
  builtAt: string | null;
  buildMs: number | null;
  rowCount: number | null;
  /** Why the newest build failed. Null once a build works. The table of the last good build stays. */
  lastError: string | null;
  /** The newest change number when the newest build failed. Null once a build works. */
  failedAtSeq: number | null;
}

export interface WarehouseDatasetDef { name: string; sql: string; indexes?: string[][] }
/** The definition a build used: who owned it and its SQL. */
export interface BuiltDefinition { ownerPack: string | null; sourceQueryId: string | null; sql: string }

export interface WarehouseDatasetStore {
  /** Ordered by owner pack, then the pack's own order. */
  list(): Promise<WarehouseDataset[]>;
  get(name: string): Promise<WarehouseDataset | undefined>;
  /** Makes `defs`, in order, the datasets `ownerPack` owns. One it no longer lists is removed. One
   *  whose SQL and indexes did not change keeps its last build. A changed one loses it, so it shows
   *  as never built. Throws `dataset <name> belongs to <pack>` when another pack owns a name, and
   *  then writes nothing. Resolves to the names it removed, whose warehouse tables the caller drops. */
  replaceForPack(ownerPack: string, defs: WarehouseDatasetDef[]): Promise<string[]>;
  /** Makes `def` the dataset query `queryId` owns: inserts it, or updates the one it already owns.
   *  A changed SQL or set of indexes clears the build, as `replaceForPack` does. Throws
   *  `dataset <name> belongs to <owner>` when a pack or another query owns the name. With `newOnly`,
   *  throws `query <id> already has the dataset <name>` instead of changing a dataset the query owns. */
  putForQuery(queryId: string, def: WarehouseDatasetDef, opts?: { newOnly?: boolean }): Promise<void>;
  getByQuery(queryId: string): Promise<WarehouseDataset | undefined>;
  /** Changes the SQL of the dataset query `queryId` owns, only while that row still has `name` and is not
   *  being deleted; never inserts. Clears the build when the SQL changed. Resolves to whether a row
   *  changed, so a query edit never recreates a dataset deleted meanwhile (Codex review of Task 3). */
  updateForQuery(queryId: string, name: string, sql: string): Promise<boolean>;
  /** With `only`, records the build only while the row still holds that definition (owner and SQL), so a
   *  build of a definition deleted and replaced meanwhile marks nothing. */
  markBuilt(name: string, built: { seq: number; ms: number; rows: number }, only?: BuiltDefinition): Promise<void>;
  /** `seq` is the newest change number at the failed try. `only` as for `markBuilt`. */
  markFailed(name: string, error: string, seq: number, only?: BuiltDefinition): Promise<void>;
  /** Forgets a dataset. With `owner`, only while that pack or query still owns it, so a delayed delete
   *  never removes a dataset another owner has taken since. Resolves to whether a row went. */
  remove(name: string, owner?: { ownerPack: string | null; sourceQueryId: string | null }): Promise<boolean>;
  /** Sets or clears `deleting`, only while that owner still owns the row. Resolves to whether it did. */
  markDeleting(name: string, owner: { ownerPack: string | null; sourceQueryId: string | null }, on: boolean): Promise<boolean>;
}

const T = 'warehouse_datasets' as const;

/** Narrows an update to the row that still holds the definition a build used. */
function onlyFor<Q extends { where: (...args: any[]) => Q }>(q: Q, only: BuiltDefinition | undefined): Q {
  if (!only) return q;
  let out = q.where('sql', '=', only.sql);
  out = only.ownerPack === null ? out.where('owner_pack', 'is', null) : out.where('owner_pack', '=', only.ownerPack);
  out = only.sourceQueryId === null ? out.where('source_query_id', 'is', null) : out.where('source_query_id', '=', only.sourceQueryId);
  return out;
}

/** Who owns a dataset, for the refusal message: the pack's id, or `query <id>`. */
function ownerOf(d: WarehouseDataset): string {
  return d.ownerPack ?? `query ${d.sourceQueryId}`;
}

function fromRow(r: Record<string, unknown>): WarehouseDataset {
  // jsonb comes back parsed on PostgreSQL and as text on pg-mem. bigint comes back as text.
  const indexes = typeof r.indexes === 'string' ? JSON.parse(r.indexes) : (r.indexes ?? []);
  const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
  return {
    name: String(r.name),
    ownerPack: r.owner_pack === null || r.owner_pack === undefined ? null : String(r.owner_pack),
    sourceQueryId: r.source_query_id === null || r.source_query_id === undefined ? null : String(r.source_query_id),
    deleting: r.deleting === true || r.deleting === 't' || r.deleting === 'true',
    sql: String(r.sql), indexes: indexes as string[][],
    position: Number(r.position),
    builtAtSeq: num(r.built_at_seq),
    builtAt: r.built_at ? new Date(r.built_at as string | number | Date).toISOString() : null,
    buildMs: num(r.build_ms), rowCount: num(r.row_count),
    lastError: (r.last_error as string | null) ?? null,
    failedAtSeq: num(r.failed_at_seq),
  };
}

export function createWarehouseDatasetStore(db: Kysely<InternalSchema>): WarehouseDatasetStore {
  const store: WarehouseDatasetStore = {
    async list() {
      const rows = await db.selectFrom(T).selectAll().orderBy('owner_pack').orderBy('position').execute();
      return rows.map((r) => fromRow(r as Record<string, unknown>));
    },
    async get(name) {
      const r = await db.selectFrom(T).selectAll().where('name', '=', name).executeTakeFirst();
      return r ? fromRow(r as Record<string, unknown>) : undefined;
    },
    async replaceForPack(ownerPack, defs) {
      const removed: string[] = [];
      await db.transaction().execute(async (trx) => {
        const existing = (await trx.selectFrom(T).selectAll().execute()).map((r) => fromRow(r as Record<string, unknown>));
        const byName = new Map(existing.map((d) => [d.name, d]));
        for (const def of defs) {
          const other = byName.get(def.name);
          if (other && other.ownerPack !== ownerPack) throw new Error(`dataset ${def.name} belongs to ${ownerOf(other)}`);
        }
        const listed = new Set(defs.map((d) => d.name));
        for (const d of existing) {
          if (d.ownerPack === ownerPack && !listed.has(d.name)) {
            await trx.deleteFrom(T).where('name', '=', d.name).execute();
            removed.push(d.name);
          }
        }
        for (const [position, def] of defs.entries()) {
          const indexes = JSON.stringify(def.indexes ?? []);
          const before = byName.get(def.name);
          if (!before) {
            await trx.insertInto(T).values({ name: def.name, owner_pack: ownerPack, sql: def.sql, indexes, position } as never).execute();
          } else if (before.sql === def.sql && JSON.stringify(before.indexes) === indexes) {
            await trx.updateTable(T).set({ position, updated_at: new Date() } as never).where('name', '=', def.name).execute();
          } else {
            await trx.updateTable(T).set({
              sql: def.sql, indexes, position, built_at_seq: null, built_at: null, build_ms: null, row_count: null, last_error: null, failed_at_seq: null, updated_at: new Date(),
            } as never).where('name', '=', def.name).execute();
          }
        }
      });
      return removed;
    },
    async putForQuery(queryId, def, opts) {
      const indexes = JSON.stringify(def.indexes ?? []);
      const refuseIfOthers = async (): Promise<WarehouseDataset | undefined> => {
        const r = await db.selectFrom(T).selectAll().where('name', '=', def.name).executeTakeFirst();
        const holder = r ? fromRow(r as Record<string, unknown>) : undefined;
        if (holder && holder.sourceQueryId !== queryId) throw new Error(`dataset ${def.name} belongs to ${ownerOf(holder)}`);
        return holder;
      };
      // Two requests can both find a name free. The insert therefore claims the name with
      // ON CONFLICT DO NOTHING and never fails on a key: when it writes nothing, the row now holding
      // the name, or this query's own row, is read again and the loop decides (Codex review, Task 1).
      for (let attempt = 0; attempt < 3; attempt++) {
        await refuseIfOthers();
        const mineRow = await db.selectFrom(T).selectAll().where('source_query_id', '=', queryId).executeTakeFirst();
        const mine = mineRow ? fromRow(mineRow as Record<string, unknown>) : undefined;
        if (!mine) {
          const inserted = await db.insertInto(T)
            .values({ name: def.name, owner_pack: null, source_query_id: queryId, sql: def.sql, indexes, position: 0 } as never)
            .onConflict((oc) => oc.doNothing()).returning('name').executeTakeFirst();
          if (inserted) return;
          continue;
        }
        if (opts?.newOnly) throw new Error(`query ${queryId} already has the dataset ${mine.name}`);
        if (mine.name === def.name && mine.sql === def.sql && JSON.stringify(mine.indexes) === indexes) return;
        try {
          const updated = await db.updateTable(T).set({
            name: def.name, sql: def.sql, indexes, built_at_seq: null, built_at: null, build_ms: null, row_count: null, last_error: null, failed_at_seq: null, updated_at: new Date(),
          } as never).where('source_query_id', '=', queryId).returning('name').executeTakeFirst();
          // No row written: another request removed this query's dataset after it was read. Read again.
          if (updated) return;
          continue;
        } catch (err) {
          // A rename onto a name another request took in the meantime.
          if ((err as { code?: string }).code !== '23505') throw err;
        }
      }
      await refuseIfOthers();
      throw new Error(`dataset ${def.name} could not be saved; try again`);
    },
    async updateForQuery(queryId, name, sqlText) {
      const out = await db.updateTable(T).set({
        sql: sqlText, built_at_seq: null, built_at: null, build_ms: null, row_count: null, last_error: null, failed_at_seq: null, updated_at: new Date(),
      } as never).where('source_query_id', '=', queryId).where('name', '=', name).where('deleting', '=', false as never)
        .returning('name').executeTakeFirst();
      return !!out;
    },
    async getByQuery(queryId) {
      const r = await db.selectFrom(T).selectAll().where('source_query_id', '=', queryId).executeTakeFirst();
      return r ? fromRow(r as Record<string, unknown>) : undefined;
    },
    async markBuilt(name, built, only) {
      await onlyFor(db.updateTable(T).set({
        built_at_seq: built.seq, built_at: new Date(), build_ms: Math.round(built.ms), row_count: built.rows, last_error: null, failed_at_seq: null, updated_at: new Date(),
      } as never).where('name', '=', name), only).execute();
    },
    async markFailed(name, error, seq, only) {
      await onlyFor(db.updateTable(T).set({ last_error: error, failed_at_seq: seq, updated_at: new Date() } as never).where('name', '=', name), only).execute();
    },
    async remove(name, owner) {
      let q = db.deleteFrom(T).where('name', '=', name);
      if (owner) {
        q = owner.ownerPack === null ? q.where('owner_pack', 'is', null) : q.where('owner_pack', '=', owner.ownerPack);
        q = owner.sourceQueryId === null ? q.where('source_query_id', 'is', null) : q.where('source_query_id', '=', owner.sourceQueryId);
      }
      const out = await q.executeTakeFirst();
      return Number(out.numDeletedRows ?? 0) > 0;
    },
    async markDeleting(name, owner, on) {
      let q = db.updateTable(T).set({ deleting: on, updated_at: new Date() } as never).where('name', '=', name);
      q = owner.ownerPack === null ? q.where('owner_pack', 'is', null) : q.where('owner_pack', '=', owner.ownerPack);
      q = owner.sourceQueryId === null ? q.where('source_query_id', 'is', null) : q.where('source_query_id', '=', owner.sourceQueryId);
      const out = await q.executeTakeFirst();
      return Number(out.numUpdatedRows ?? 0) > 0;
    },
  };
  return store;
}
