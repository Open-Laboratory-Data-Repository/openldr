import type { Kysely } from 'kysely';
import {
  assertDatasetName, buildWarehouseDataset, DatasetSupersededError, dropWarehouseDataset,
  type ExplorerGroupStore, type InternalSchema, type WarehouseDataset, type WarehouseDatasetDef, type WarehouseDatasetStore,
} from '@openldr/db';
import { validateSelectSql } from '@openldr/dashboards';
import { redact } from '@openldr/core';
import { readWarehouseReading } from './warehouse-status';

// Datasets a content pack defines (pack datasets design, 2026-11-19). A dataset is a name and one
// SELECT. Its result is kept as the warehouse table `dataset.<name>`, so a report reads a table made
// once and does not redo a heavy step on every run. On 2.3 million requests that took two reports
// from 37 and 31 seconds to 4.5 and 2.9.

export type PackDataset = WarehouseDatasetDef;

export interface DatasetBuildResult { name: string; ok: boolean; rows?: number; ms?: number; error?: string }

/** A saved query's SQL or parameters break the dataset rules: one read-only SELECT, no parameters.
 *  The caller refuses the change to the query, which keeps its old SQL and its dataset. */
export class QueryDatasetRuleError extends Error {}

/** A saved query's dataset is `dataset.q_<name>`, so it never takes a pack's name (design decision 11). */
export const QUERY_DATASET_PREFIX = 'q_';

export interface WarehouseDatasetService {
  list(): Promise<WarehouseDataset[]>;
  /** Throws on the first problem and writes nothing: a warehouse that is not PostgreSQL, SQL that is
   *  not one read-only SELECT, a name another pack owns. */
  check(ownerPack: string, defs: PackDataset[]): Promise<void>;
  /** Saves the definitions and builds each, in the pack's order. Throws at the first build that
   *  fails, after recording its error. The ones after it stay saved and unbuilt. */
  install(ownerPack: string, defs: PackDataset[]): Promise<void>;
  /** Rebuilds one dataset, or all of them in order. A build that fails is reported, not thrown.
   *  Throws only for a name that is not a dataset. */
  rebuild(name?: string): Promise<DatasetBuildResult[]>;
  /** Rebuilds the datasets that are out of date, and only while the warehouse is up to date.
   *  Resolves to the names it rebuilt. */
  refreshDue(): Promise<string[]>;
  /** Drops the built table and forgets the dataset. */
  remove(name: string): Promise<void>;
  /** Saves `sql` as the dataset `q_<name>` that query `queryId` owns, and builds it in its turn. Throws,
   *  writing nothing, for a warehouse that is not PostgreSQL, a bad name, SQL that is not one read-only
   *  SELECT (QueryDatasetRuleError), or a query that already has a dataset. A failed build is reported. */
  saveForQuery(queryId: string, sql: string, name: string): Promise<DatasetBuildResult>;
  /** Keeps the dataset of query `queryId` in step with its new SQL: nothing when it has none. Throws
   *  QueryDatasetRuleError, writing nothing, when `params` is not empty or the SQL is not one SELECT.
   *  Rebuilds when the SQL changed. */
  followQuery(queryId: string, sql: string, params: unknown[]): Promise<void>;
  /** Drops the table and forgets the dataset of query `queryId`, in its turn. Nothing when it has none. */
  removeForQuery(queryId: string): Promise<void>;
  /** True while a build runs in this process. */
  building(): boolean;
}

export interface WarehouseDatasetDeps {
  store: WarehouseDatasetStore;
  /** The Query page's groups. A new dataset is placed in a group named for its pack. */
  groups: Pick<ExplorerGroupStore, 'placeIfUnplaced' | 'forgetItem'>;
  internalDb: Kysely<InternalSchema>;
  warehouseDb: Kysely<any>;
  engine: 'postgres' | 'mssql' | 'mysql';
  logger: { info(o: unknown, m?: string): void; warn(o: unknown, m?: string): void; error(o: unknown, m?: string): void };
  build?: typeof buildWarehouseDataset;
  drop?: typeof dropWarehouseDataset;
}

/** Throws QueryDatasetRuleError when a saved query's SQL is not one read-only SELECT. */
function checkQuerySql(name: string, sql: string): void {
  try {
    validateSelectSql(sql, 'postgres');
  } catch (err) {
    throw new QueryDatasetRuleError(`dataset ${name}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** One sentence for the screen and the stored row: the first line, with secrets masked. The lines
 *  after it are the statement text PostgreSQL echoes back. */
function errorText(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return redact(message.split('\n')[0] ?? '').slice(0, 500);
}

export function createWarehouseDatasetService(deps: WarehouseDatasetDeps): WarehouseDatasetService {
  const build = deps.build ?? buildWarehouseDataset;
  const drop = deps.drop ?? dropWarehouseDataset;

  // Builds in this process run one after the other. A build reads whole warehouse tables, so two at
  // once would only slow each other and every report beside them.
  let queue: Promise<unknown> = Promise.resolve();
  let waiting = 0;
  function inTurn<T>(fn: () => Promise<T>): Promise<T> {
    waiting += 1;
    const run = queue.then(fn, fn);
    queue = run.then(() => undefined, () => undefined).finally(() => { waiting -= 1; });
    return run;
  }

  async function buildOne(def: WarehouseDataset | (PackDataset & { name: string })): Promise<DatasetBuildResult> {
    // Build what is saved now, not what the caller read earlier: a dataset deleted, or a query's SQL
    // changed, while this build waited its turn must not come back as an old table (Codex review of
    // Task 3). A dataset that is gone is skipped and nothing is recorded.
    const current = await deps.store.get(def.name);
    if (!current || current.deleting) return { name: def.name, ok: false, error: `no dataset named ${def.name}` };
    def = current;
    // Another process (a CLI command beside the server) has its own queue, so only the warehouse lock
    // orders us. The builder asks this under that lock, and the result is recorded only against the
    // definition built (Codex review of Task 3).
    const only = { ownerPack: current.ownerPack, sourceQueryId: current.sourceQueryId, sql: current.sql };
    const indexesNow = JSON.stringify(current.indexes);
    const stillCurrent = async (): Promise<boolean> => {
      const now = await deps.store.get(current.name);
      return !!now && !now.deleting && now.ownerPack === only.ownerPack && now.sourceQueryId === only.sourceQueryId
        && now.sql === only.sql && JSON.stringify(now.indexes) === indexesNow;
    };
    // Read BEFORE the build, and it is what the WAREHOUSE has reached (`cursor`), not the newest
    // change saved (`head`). A table built during an import holds only what the warehouse held, so
    // it must read as out of date until the warehouse has caught up and it is built again. A record
    // saved while the build runs leaves it out of date the same way.
    const before = await readWarehouseReading(deps.internalDb);
    const started = Date.now();
    try {
      const { rows } = await build(deps.warehouseDb, { name: def.name, sql: def.sql, indexes: def.indexes }, { stillCurrent });
      const ms = Date.now() - started;
      await deps.store.markBuilt(def.name, { seq: before.cursor, ms, rows }, only);
      return { name: def.name, ok: true, rows, ms };
    } catch (err) {
      const error = errorText(err);
      // Its definition was deleted or replaced: nothing was published, and nothing is recorded.
      if (err instanceof DatasetSupersededError) return { name: def.name, ok: false, error };
      await deps.store.markFailed(def.name, error, before.head, only);
      deps.logger.warn({ dataset: def.name, error }, 'a pack dataset failed to build; the last good table stays');
      return { name: def.name, ok: false, error };
    }
  }

  /** Deletes a dataset: the definition first, so a build from now on finds it gone and publishes
   *  nothing; then the table, under the name's lock, unless a definition holds the name again by then.
   *  The definition goes only while `d`'s owner still owns it (Codex review of Task 3). */
  async function forget(d: WarehouseDataset): Promise<void> {
    const owner = { ownerPack: d.ownerPack, sourceQueryId: d.sourceQueryId };
    // Marked first, so a build from now on treats it as gone. The row itself stays until the table is
    // really dropped: a drop PostgreSQL refuses (a view depends on the table) clears the mark and leaves
    // the dataset listed, so the delete can be tried again (Codex review of Task 3). Nothing cascades.
    if (!(await deps.store.markDeleting(d.name, owner, true))) return;
    try {
      await drop(deps.warehouseDb, d.name, { stillGone: async () => {
        const now = await deps.store.get(d.name);
        return !now || (now.deleting && now.ownerPack === owner.ownerPack && now.sourceQueryId === owner.sourceQueryId);
      } });
    } catch (err) {
      await deps.store.markDeleting(d.name, owner, false);
      throw err;
    }
    await deps.store.remove(d.name, owner);
    await deps.groups.forgetItem('dataset', d.name);
  }

  /** True when the dataset was never built, or the warehouse has changed since its last build. */
  async function isStale(name: string): Promise<boolean> {
    const [d, reading] = await Promise.all([deps.store.get(name), readWarehouseReading(deps.internalDb)]);
    return !d || d.builtAtSeq === null || d.builtAtSeq < reading.head;
  }

  const service: WarehouseDatasetService = {
    list: () => deps.store.list(),

    async check(ownerPack, defs) {
      if (deps.engine !== 'postgres') throw new Error('datasets need a PostgreSQL warehouse');
      for (const def of defs) {
        if (def.name.startsWith(QUERY_DATASET_PREFIX)) throw new Error(`dataset ${def.name}: names starting ${QUERY_DATASET_PREFIX} are kept for saved queries`);
      }
      for (const def of defs) {
        try {
          validateSelectSql(def.sql, 'postgres');
        } catch (err) {
          throw new Error(`dataset ${def.name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      const existing = new Map((await deps.store.list()).map((d) => [d.name, d.ownerPack]));
      for (const def of defs) {
        const owner = existing.get(def.name);
        if (owner && owner !== ownerPack) throw new Error(`dataset ${def.name} belongs to ${owner}`);
      }
    },

    async install(ownerPack, defs) {
      await service.check(ownerPack, defs);
      const removed = await deps.store.replaceForPack(ownerPack, defs);
      // A dataset this version of the pack no longer lists: its table goes too, or it would stay in
      // the warehouse with old rows, in no list, with nothing able to delete it.
      for (const name of removed) {
        await inTurn(() => drop(deps.warehouseDb, name, { stillGone: async () => !(await deps.store.get(name)) }));
        await deps.groups.forgetItem('dataset', name);
      }
      // Where it came from shows in the list: a new dataset starts in a group named for its pack.
      // One a person has since moved, or taken out of every group, stays where they put it.
      for (const def of defs) await deps.groups.placeIfUnplaced('dataset', def.name, ownerPack);
      for (const def of defs) {
        const out = await inTurn(async () => ((await isStale(def.name)) ? buildOne(def) : null));
        if (out && !out.ok) throw new Error(`dataset ${def.name}: ${out.error}`);
      }
    },

    rebuild(name) {
      // The whole call takes its turn, the listing too, so `building()` is true from the moment a
      // rebuild is asked for.
      return inTurn(async () => {
        const all = await deps.store.list();
        const chosen = name === undefined ? all : all.filter((d) => d.name === name);
        if (name !== undefined && chosen.length === 0) throw new Error(`no dataset named ${name}`);
        const out: DatasetBuildResult[] = [];
        for (const d of chosen) out.push(await buildOne(d));
        return out;
      });
    },

    async refreshDue() {
      const reading = await readWarehouseReading(deps.internalDb);
      if (reading.behind > 0) return [];
      // Out of date: never built, or built before the newest change. One whose build failed is left
      // alone until a newer change exists: without that, a dataset that cannot build was rebuilt
      // every tick, reading whole warehouse tables each time.
      const stale = (await deps.store.list()).filter((d) => !d.deleting && (d.builtAtSeq === null || d.builtAtSeq < reading.head)
        && !(d.failedAtSeq !== null && d.failedAtSeq >= reading.head));
      if (stale.length === 0) return [];
      return inTurn(async () => {
        const done: string[] = [];
        // Checked again now that its turn has come: an install or a rebuild that ran first may
        // have built it. On the first real install the refresher built four datasets a second time.
        for (const d of stale) {
          if (!(await isStale(d.name))) continue;
          const out = await buildOne(d);
          if (out.ok) done.push(d.name);
        }
        return done;
      });
    },

    async remove(name) {
      const d = await deps.store.get(name);
      if (!d) throw new Error(`no dataset named ${name}`);
      await inTurn(() => forget(d));
    },

    async saveForQuery(queryId, sql, name) {
      if (deps.engine !== 'postgres') throw new Error('datasets need a PostgreSQL warehouse');
      const full = `${QUERY_DATASET_PREFIX}${name}`;
      assertDatasetName(full);
      checkQuerySql(full, sql);
      // In its turn, so a deletion queued before it finishes first. newOnly: two saves of one query at
      // once cannot both pass a check made first; the store's claim refuses the second, so no first
      // table is left behind under a renamed row.
      return inTurn(async () => {
        await deps.store.putForQuery(queryId, { name: full, sql }, { newOnly: true });
        return buildOne({ name: full, sql });
      });
    },
    async followQuery(queryId, sql, params) {
      // Decided before the build queue: a query with no dataset, an unchanged SQL, or a change that
      // breaks the rules never waits behind builds (final review). The per-query lock every caller holds
      // stops a dataset save landing in between.
      const mine = await deps.store.getByQuery(queryId);
      if (!mine) return;
      if (params.length > 0) throw new QueryDatasetRuleError(`dataset ${mine.name}: a query with parameters cannot be a dataset`);
      checkQuerySql(mine.name, sql);
      if (mine.sql === sql) return;
      // The update and build take their turn. Update only: when the dataset was deleted or is being
      // deleted since it was read, nothing matches and nothing is recreated or built.
      await inTurn(async () => {
        if (!(await deps.store.updateForQuery(queryId, mine.name, sql))) return;
        await buildOne({ name: mine.name, sql, indexes: mine.indexes });
      });
    },
    async removeForQuery(queryId) {
      // A query with no dataset never waits behind builds (final review).
      if (!(await deps.store.getByQuery(queryId))) return;
      await inTurn(async () => {
        const mine = await deps.store.getByQuery(queryId);
        if (mine) await forget(mine);
      });
    },
    building: () => waiting > 0,
  };
  return service;
}

export interface DatasetRefresher {
  tickOnce(): Promise<void>;
  stop(): void;
}

/**
 * Keeps pack datasets up to date in a long-lived process. Every `intervalMs` it asks whether the
 * warehouse is up to date. Only on the second yes in a row does it rebuild what is out of date.
 *
 * Why two in a row: during an import the warehouse step can catch up for an instant between two
 * pages. A rebuild reads whole tables and takes tens of seconds at 2 million requests, so starting
 * one then would compete with the import and be out of date before it ended.
 */
export function createDatasetRefresher(deps: {
  upToDate: () => Promise<boolean>;
  refreshDue: () => Promise<string[]>;
  logger: { info(o: unknown, m?: string): void; error(o: unknown, m?: string): void };
  intervalMs?: number;
}): DatasetRefresher {
  let stopped = false;
  let streak = 0;
  let active: Promise<void> | undefined;
  function tickOnce(): Promise<void> {
    if (stopped) return Promise.resolve();
    if (active) return active;
    active = (async () => {
      streak = (await deps.upToDate()) ? streak + 1 : 0;
      if (streak < 2) return;
      const rebuilt = await deps.refreshDue();
      if (rebuilt.length > 0) deps.logger.info({ datasets: rebuilt }, 'pack datasets rebuilt');
    })()
      .catch((err) => { deps.logger.error({ err }, 'pack dataset refresh failed'); })
      .finally(() => { active = undefined; });
    return active;
  }
  const timer = setInterval(() => { void tickOnce(); }, deps.intervalMs ?? 15_000);
  timer.unref?.();
  return { tickOnce, stop() { stopped = true; clearInterval(timer); } };
}

/** PostgreSQL's words for a table that is not there, when the table is a dataset. A report can run
 *  before its dataset's first build, or after a first build that failed. */
const MISSING_DATASET = /relation "dataset\.([a-z][a-z0-9_]*)" does not exist/;

/** A plain sentence for a database error that means a dataset is not built yet. Null for any other. */
export function datasetNotBuiltMessage(message: string): string | null {
  const m = MISSING_DATASET.exec(message);
  return m ? `The dataset ${m[1]} is not built yet, or there is no dataset of that name.` : null;
}

/** Runs `operation`. An error that means a dataset is not built yet is thrown again with the plain
 *  sentence. Every other error passes through unchanged. */
export async function withDatasetMessage<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (err) {
    const plain = datasetNotBuiltMessage(err instanceof Error ? err.message : String(err));
    if (plain) throw new Error(plain);
    throw err;
  }
}

/** One dataset as a list shows it. `stale` is true when the warehouse has changed since its last
 *  build, or it was never built. */
export interface DatasetListItem {
  name: string; ownerPack: string | null; sourceQueryId: string | null; group: string | null; rowCount: number | null; builtAt: string | null; buildMs: number | null; lastError: string | null; stale: boolean;
}

/** The list for the Query page and the CLI: one definition of `stale` for both. */
export async function listDatasetsWithState(
  service: Pick<WarehouseDatasetService, 'list'>, internalDb: Kysely<InternalSchema>, groups: Pick<ExplorerGroupStore, 'itemGroups'>,
): Promise<DatasetListItem[]> {
  const [all, reading, placed] = await Promise.all([service.list(), readWarehouseReading(internalDb), groups.itemGroups('dataset')]);
  return all.map((d) => ({
    name: d.name, ownerPack: d.ownerPack, sourceQueryId: d.sourceQueryId, group: placed[d.name] ?? null, rowCount: d.rowCount, builtAt: d.builtAt, buildMs: d.buildMs, lastError: d.lastError,
    stale: d.builtAtSeq === null || d.builtAtSeq < reading.head,
  }));
}

/** A group name as stored: trimmed, 1 to 200 characters, as for custom query groups. */
export function explorerGroupName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') throw new Error('a group needs a name');
  if (trimmed.length > 200) throw new Error('a group name is at most 200 characters');
  return trimmed;
}

