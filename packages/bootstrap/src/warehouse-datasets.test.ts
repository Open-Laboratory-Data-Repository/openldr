import { describe, expect, it } from 'vitest';
import { makeMigratedDb } from '@openldr/db/testing';
import { advanceCursor, createExplorerGroupStore, createFhirStore, createWarehouseDatasetStore } from '@openldr/db';
import { createWarehouseDatasetService, createDatasetRefresher, datasetNotBuiltMessage, withDatasetMessage, QueryDatasetRuleError } from './warehouse-datasets';
import { readWarehouseReading } from './warehouse-status';

const quiet = { info() {}, warn() {}, error() {}, debug() {} } as never;

async function world(opts: { engine?: 'postgres' | 'mssql' | 'mysql'; failing?: string[] } = {}) {
  const db = await makeMigratedDb();
  const store = createWarehouseDatasetStore(db as never);
  const groups = createExplorerGroupStore(db as never);
  const fhir = createFhirStore(db as never);
  const built: string[] = [];
  const dropped: string[] = [];
  const failing = new Set(opts.failing ?? []);
  let running = 0;
  let overlapped = false;
  let duringBuild: (() => Promise<void>) | null = null;
  const service = createWarehouseDatasetService({
    store, groups, internalDb: db as never, warehouseDb: {} as never, engine: opts.engine ?? 'postgres', logger: quiet,
    build: async (_db, def) => {
      running += 1;
      if (running > 1) overlapped = true;
      await new Promise((r) => setTimeout(r, 5));
      if (duringBuild) await duringBuild();
      running -= 1;
      if (failing.has(def.name)) throw new Error(`relation "nope" does not exist\nLINE 1: select`);
      built.push(def.name);
      return { rows: 7 };
    },
    drop: async (_db, name) => { dropped.push(name); },
  });
  /** Moves the warehouse cursor to the newest change: the warehouse is up to date. */
  const catchUp = async () => { await advanceCursor(db as never, 'projection', (await readWarehouseReading(db as never)).head); };
  const save = (id: string) => fhir.save({ resourceType: 'Patient', id } as never);
  return { db, store, groups, service, built, dropped, failing, catchUp, save, overlapped: () => overlapped, onBuild: (f: (() => Promise<void>) | null) => { duringBuild = f; } };
}

describe('pack datasets: check', () => {
  it('check_refuses_a_warehouse_that_is_not_postgresql', async () => {
    const w = await world({ engine: 'mssql' });
    await expect(w.service.check('p', [{ name: 'abc', sql: 'select 1' }])).rejects.toThrow('datasets need a PostgreSQL warehouse');
    await w.db.destroy();
  });
  it('check_refuses_sql_that_is_not_one_select', async () => {
    const w = await world();
    await expect(w.service.check('p', [{ name: 'abc', sql: 'delete from patients' }])).rejects.toThrow(/dataset abc: /);
    await expect(w.service.check('p', [{ name: 'abc', sql: 'select 1; select 2' }])).rejects.toThrow(/dataset abc: /);
    expect(await w.store.list()).toEqual([]);
    await w.db.destroy();
  });
  it('check_refuses_a_name_another_pack_owns', async () => {
    const w = await world();
    await w.catchUp();
    await w.service.install('first', [{ name: 'abc', sql: 'select 1' }]);
    await expect(w.service.check('second', [{ name: 'abc', sql: 'select 2' }])).rejects.toThrow('dataset abc belongs to first');
    await w.db.destroy();
  });
});

describe('pack datasets: install and rebuild', () => {
  it('install_saves_and_builds_in_the_packs_order', async () => {
    const w = await world();
    await w.catchUp();
    const head = (await readWarehouseReading(w.db as never)).head;
    await w.service.install('p', [{ name: 'zzz', sql: 'select 1' }, { name: 'aaa', sql: 'select 2' }]);
    expect(w.built).toEqual(['zzz', 'aaa']);
    expect((await w.service.list()).map((d) => [d.name, d.builtAtSeq, d.rowCount, d.lastError])).toEqual([['zzz', head, 7, null], ['aaa', head, 7, null]]);
    await w.db.destroy();
  });
  it('install_stops_at_the_first_failed_build_and_records_its_error', async () => {
    const w = await world({ failing: ['bad'] });
    await expect(w.service.install('p', [{ name: 'one', sql: 'select 1' }, { name: 'bad', sql: 'select 2' }, { name: 'two', sql: 'select 3' }])).rejects.toThrow('dataset bad: relation "nope" does not exist');
    expect(w.built).toEqual(['one']);
    const bad = await w.store.get('bad');
    // The first line only, so a stored error is one sentence and holds no statement text.
    expect(bad).toMatchObject({ lastError: 'relation "nope" does not exist', builtAtSeq: null });
    expect(await w.store.get('two')).toMatchObject({ builtAtSeq: null, lastError: null });
    await w.db.destroy();
  });
  it('a_failed_rebuild_keeps_the_built_values_and_sets_the_error', async () => {
    const w = await world();
    await w.catchUp();
    await w.service.install('p', [{ name: 'abc', sql: 'select 1' }]);
    const before = await w.store.get('abc');
    w.failing.add('abc');
    expect(await w.service.rebuild('abc')).toEqual([{ name: 'abc', ok: false, error: 'relation "nope" does not exist' }]);
    expect(await w.store.get('abc')).toMatchObject({ builtAtSeq: before!.builtAtSeq, rowCount: 7, lastError: 'relation "nope" does not exist' });
    await w.db.destroy();
  });
  it('rebuild_with_no_name_rebuilds_all_in_order_and_an_unknown_name_is_refused', async () => {
    const w = await world();
    await w.service.install('p', [{ name: 'one', sql: 'select 1' }, { name: 'two', sql: 'select 2' }]);
    w.built.length = 0;
    const out = await w.service.rebuild();
    expect(out.map((o) => [o.name, o.ok, o.rows])).toEqual([['one', true, 7], ['two', true, 7]]);
    expect(w.built).toEqual(['one', 'two']);
    await expect(w.service.rebuild('nope')).rejects.toThrow('no dataset named nope');
    await w.db.destroy();
  });
  it('builds_run_one_at_a_time', async () => {
    const w = await world();
    await w.service.install('p', [{ name: 'one', sql: 'select 1' }, { name: 'two', sql: 'select 2' }]);
    expect(w.service.building()).toBe(false);
    const both = Promise.all([w.service.rebuild(), w.service.rebuild('two')]);
    expect(w.service.building()).toBe(true);
    await both;
    expect(w.overlapped()).toBe(false);
    expect(w.service.building()).toBe(false);
    await w.db.destroy();
  });
  it('remove_drops_the_table_and_the_row', async () => {
    const w = await world();
    await w.service.install('p', [{ name: 'abc', sql: 'select 1' }]);
    await w.service.remove('abc');
    expect(w.dropped).toEqual(['abc']);
    expect(await w.service.list()).toEqual([]);
    await expect(w.service.remove('abc')).rejects.toThrow('no dataset named abc');
    await w.db.destroy();
  });
});

describe('pack datasets: groups', () => {
  it('a_new_dataset_starts_in_a_group_named_for_its_pack_and_a_reinstall_keeps_where_it_was_moved', async () => {
    const w = await world();
    await w.service.install('reports-zm', [{ name: 'abc', sql: 'select 1' }, { name: 'abd', sql: 'select 2' }]);
    expect(await w.groups.itemGroups('dataset')).toEqual({ abc: 'reports-zm', abd: 'reports-zm' });
    await w.groups.setItemGroup('dataset', 'abc', 'Turnaround');
    await w.groups.setItemGroup('dataset', 'abd', null);
    await w.service.install('reports-zm', [{ name: 'abc', sql: 'select 11' }, { name: 'abd', sql: 'select 2' }, { name: 'abe', sql: 'select 3' }]);
    expect(await w.groups.itemGroups('dataset')).toEqual({ abc: 'Turnaround', abd: null, abe: 'reports-zm' });
    await w.db.destroy();
  });
  it('a_removed_dataset_is_forgotten_by_its_group', async () => {
    const w = await world();
    await w.service.install('p', [{ name: 'abc', sql: 'select 1' }]);
    await w.service.remove('abc');
    expect(await w.groups.itemGroups('dataset')).toEqual({});
    await w.db.destroy();
  });
});

describe('pack datasets: refresh', () => {
  it('refresh_does_nothing_while_the_warehouse_is_behind', async () => {
    const w = await world();
    await w.catchUp();
    await w.service.install('p', [{ name: 'abc', sql: 'select 1' }]);
    w.built.length = 0;
    await w.save('p1');
    expect(await w.service.refreshDue()).toEqual([]);
    expect(w.built).toEqual([]);
    await w.db.destroy();
  });
  it('refresh_rebuilds_only_the_stale_ones_when_up_to_date', async () => {
    const w = await world();
    await w.catchUp();
    await w.service.install('p', [{ name: 'old', sql: 'select 1' }]);
    await w.save('p1');
    await w.catchUp();
    await w.service.install('q', [{ name: 'new', sql: 'select 2' }]);
    w.built.length = 0;
    expect(await w.service.refreshDue()).toEqual(['old']);
    expect(w.built).toEqual(['old']);
    expect(await w.service.refreshDue()).toEqual([]);
    await w.db.destroy();
  });
  it('a_change_saved_during_a_build_leaves_the_dataset_stale', async () => {
    const w = await world();
    await w.catchUp();
    await w.service.install('p', [{ name: 'abc', sql: 'select 1' }]);
    await w.save('p1');
    await w.catchUp();
    let once = true;
    w.onBuild(async () => { if (once) { once = false; await w.save('p2'); } });
    expect(await w.service.refreshDue()).toEqual(['abc']);
    w.onBuild(null);
    await w.catchUp();
    expect(await w.service.refreshDue()).toEqual(['abc']);
    expect(await w.service.refreshDue()).toEqual([]);
    await w.db.destroy();
  });
  it('an_install_and_a_refresh_at_once_build_each_dataset_once', async () => {
    const w = await world();
    await w.catchUp();
    // The refresh is asked for while the install is still building. It takes its turn after it.
    const installing = w.service.install('p', [{ name: 'one', sql: 'select 1' }, { name: 'two', sql: 'select 2' }]);
    await new Promise((r) => setTimeout(r, 2));
    const refreshed = w.service.refreshDue();
    await installing;
    await refreshed;
    // Whichever of the two built `two`, each dataset was built once.
    expect(w.built).toEqual(['one', 'two']);
    await w.db.destroy();
  });

  it('an_install_does_not_build_again_what_a_refresh_just_built', async () => {
    const w = await world();
    await w.catchUp();
    await w.service.install('p', [{ name: 'one', sql: 'select 1' }]);
    w.built.length = 0;
    // The same definitions again, with nothing changed since: nothing to build.
    await w.service.install('p', [{ name: 'one', sql: 'select 1' }]);
    expect(w.built).toEqual([]);
    // A changed definition is built.
    await w.service.install('p', [{ name: 'one', sql: 'select 11' }]);
    expect(w.built).toEqual(['one']);
    await w.db.destroy();
  });

  // Review findings 2 and 3.
  it('a_dataset_whose_build_fails_is_tried_again_only_after_the_next_change', async () => {
    const w = await world({ failing: ['abc'] });
    await w.catchUp();
    await expect(w.service.install('p', [{ name: 'abc', sql: 'select 1' }])).rejects.toThrow();
    w.built.length = 0;
    let tries = 0;
    w.onBuild(async () => { tries += 1; });
    // Nothing changed since it failed: no retry, however often the refresher asks.
    expect(await w.service.refreshDue()).toEqual([]);
    expect(await w.service.refreshDue()).toEqual([]);
    expect(tries).toBe(0);
    await w.save('p1');
    await w.catchUp();
    w.failing.clear();
    expect(await w.service.refreshDue()).toEqual(['abc']);
    expect(await w.store.get('abc')).toMatchObject({ lastError: null, failedAtSeq: null });
    await w.db.destroy();
  });

  it('a_dataset_built_while_the_warehouse_is_behind_is_rebuilt_once_it_catches_up', async () => {
    const w = await world();
    await w.catchUp();
    await w.save('p1');
    // Installed mid-import: the warehouse holds less than was saved, so the table is incomplete.
    await w.service.install('p', [{ name: 'abc', sql: 'select 1' }]);
    w.built.length = 0;
    await w.catchUp();
    expect(await w.service.refreshDue()).toEqual(['abc']);
    expect(await w.service.refreshDue()).toEqual([]);
    await w.db.destroy();
  });

  it('a_new_version_of_a_pack_drops_the_tables_of_datasets_it_no_longer_lists', async () => {
    const w = await world();
    await w.service.install('p', [{ name: 'keep', sql: 'select 1' }, { name: 'gone', sql: 'select 2' }]);
    await w.service.install('p', [{ name: 'keep', sql: 'select 1' }]);
    expect(w.dropped).toEqual(['gone']);
    expect((await w.service.list()).map((d) => d.name)).toEqual(['keep']);
    await w.db.destroy();
  });
});

describe('pack datasets: the refresher', () => {
  it('rebuilds_only_after_two_checks_in_a_row_find_the_warehouse_up_to_date', async () => {
    const calls: string[] = [];
    let upToDate = false;
    const refresher = createDatasetRefresher({
      upToDate: async () => upToDate,
      refreshDue: async () => { calls.push('refresh'); return []; },
      logger: quiet, intervalMs: 1_000_000,
    });
    await refresher.tickOnce();
    upToDate = true;
    await refresher.tickOnce();
    expect(calls).toEqual([]);
    await refresher.tickOnce();
    expect(calls).toEqual(['refresh']);
    upToDate = false;
    await refresher.tickOnce();
    upToDate = true;
    await refresher.tickOnce();
    expect(calls).toEqual(['refresh']);
    refresher.stop();
  });
  it('a_refresh_that_throws_does_not_stop_the_refresher', async () => {
    let n = 0;
    const refresher = createDatasetRefresher({ upToDate: async () => true, refreshDue: async () => { n += 1; throw new Error('boom'); }, logger: quiet, intervalMs: 1_000_000 });
    await refresher.tickOnce(); await refresher.tickOnce(); await refresher.tickOnce();
    expect(n).toBe(2);
    refresher.stop();
  });
});

describe('pack datasets: a report run before its dataset exists', () => {
  it('names_the_dataset_that_is_not_built_yet', () => {
    expect(datasetNotBuiltMessage('relation "dataset.zm_request_times" does not exist')).toBe('The dataset zm_request_times is not built yet, or there is no dataset of that name.');
    expect(datasetNotBuiltMessage('relation "patients_x" does not exist')).toBeNull();
    expect(datasetNotBuiltMessage('syntax error at or near "selct"')).toBeNull();
  });
  it('replaces_only_that_error', async () => {
    await expect(withDatasetMessage(async () => { throw new Error('relation "dataset.abc" does not exist'); })).rejects.toThrow('The dataset abc is not built yet, or there is no dataset of that name.');
    await expect(withDatasetMessage(async () => { throw new Error('division by zero'); })).rejects.toThrow('division by zero');
    expect(await withDatasetMessage(async () => 4)).toBe(4);
  });
});

describe('query datasets: save, follow and remove (save a query as a dataset, Task 3)', () => {
  it('saveForQuery_builds_dataset_q_orders_in_no_group', async () => {
    const w = await world();
    await w.catchUp();
    expect(await w.service.saveForQuery('cq_1', 'select 1', 'orders')).toMatchObject({ name: 'q_orders', ok: true, rows: 7 });
    expect(await w.store.get('q_orders')).toMatchObject({ sourceQueryId: 'cq_1', ownerPack: null, sql: 'select 1' });
    expect(w.built).toEqual(['q_orders']);
    expect((await w.groups.itemGroups('dataset'))['q_orders'] ?? null).toBeNull();
    await w.db.destroy();
  });

  it('saveForQuery_refuses_the_names_Orders_x__y_and_a_47_character_name_and_writes_nothing', async () => {
    const w = await world();
    for (const bad of ['Orders', 'x__y', 'a'.repeat(47)]) {
      await expect(w.service.saveForQuery('cq_1', 'select 1', bad)).rejects.toThrow(/dataset name must be/);
    }
    expect(await w.store.list()).toEqual([]);
    await w.db.destroy();
  });

  it('saveForQuery_refuses_a_query_that_already_has_a_dataset', async () => {
    const w = await world();
    await w.service.saveForQuery('cq_1', 'select 1', 'orders');
    await expect(w.service.saveForQuery('cq_1', 'select 1', 'other')).rejects.toThrow('query cq_1 already has the dataset q_orders');
    expect((await w.store.list()).map((d) => d.name)).toEqual(['q_orders']);
    await w.db.destroy();
  });

  it('saveForQuery_refuses_a_warehouse_that_is_not_postgresql_and_sql_that_is_not_one_select', async () => {
    const m = await world({ engine: 'mssql' });
    await expect(m.service.saveForQuery('cq_1', 'select 1', 'orders')).rejects.toThrow('datasets need a PostgreSQL warehouse');
    await m.db.destroy();
    const w = await world();
    await expect(w.service.saveForQuery('cq_1', 'select 1; select 2', 'orders')).rejects.toThrow(QueryDatasetRuleError);
    expect(await w.store.list()).toEqual([]);
    await w.db.destroy();
  });

  it('followQuery_with_a_parameter_throws_QueryDatasetRuleError_and_leaves_the_row', async () => {
    const w = await world();
    await w.service.saveForQuery('cq_1', 'select 1', 'orders');
    await expect(w.service.followQuery('cq_1', 'select 2', [{ name: 'from' }])).rejects.toThrow(QueryDatasetRuleError);
    expect((await w.store.get('q_orders'))?.sql).toBe('select 1');
    await w.db.destroy();
  });

  it('followQuery_with_new_sql_saves_it_and_rebuilds', async () => {
    const w = await world();
    await w.catchUp();
    await w.service.saveForQuery('cq_1', 'select 1', 'orders');
    await w.service.followQuery('cq_1', 'select 2', []);
    expect(await w.store.get('q_orders')).toMatchObject({ sql: 'select 2', rowCount: 7 });
    expect(w.built).toEqual(['q_orders', 'q_orders']);
    await w.db.destroy();
  });

  it('followQuery_for_a_query_with_no_dataset_does_nothing', async () => {
    const w = await world();
    await w.service.followQuery('cq_9', 'select 1; select 2', [{ name: 'from' }]);
    expect(await w.store.list()).toEqual([]);
    await w.db.destroy();
  });

  it('removeForQuery_drops_table_and_row_and_does_nothing_for_a_query_with_none', async () => {
    const w = await world();
    await w.service.saveForQuery('cq_1', 'select 1', 'orders');
    await w.service.removeForQuery('cq_1');
    await w.service.removeForQuery('cq_9');
    expect(w.dropped).toEqual(['q_orders']);
    expect(await w.store.list()).toEqual([]);
    await w.db.destroy();
  });

  it('removeForQuery_during_a_running_build_waits_its_turn_then_drops_both', async () => {
    const w = await world();
    await w.service.saveForQuery('cq_1', 'select 1', 'orders');
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    w.onBuild(() => gate);
    const rebuilding = w.service.rebuild('q_orders');
    const removing = w.service.removeForQuery('cq_1');
    await new Promise((r) => setTimeout(r, 20));
    expect(w.dropped).toEqual([]);
    w.onBuild(null);
    release();
    await rebuilding;
    await removing;
    expect(w.dropped).toEqual(['q_orders']);
    expect(await w.store.list()).toEqual([]);
    await w.db.destroy();
  });

  it('check_refuses_a_pack_dataset_named_q_x', async () => {
    const w = await world();
    await expect(w.service.check('p', [{ name: 'q_x', sql: 'select 1' }])).rejects.toThrow('dataset q_x: names starting q_ are kept for saved queries');
    await w.db.destroy();
  });
});

describe('query datasets: nothing rebuilds a dataset after its deletion (Codex review of Task 3)', () => {
  it('a_query_edit_that_overlaps_its_deletion_does_not_rebuild_it', async () => {
    const w = await world();
    await w.catchUp();
    await w.service.saveForQuery('cq_1', 'select 1', 'trial');
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    w.onBuild(() => gate);
    const blocking = w.service.rebuild('q_trial');
    const removing = w.service.removeForQuery('cq_1');
    const following = w.service.followQuery('cq_1', 'select 2', []);
    await new Promise((r) => setTimeout(r, 20));
    w.onBuild(null);
    release();
    await Promise.all([blocking, removing, following]);
    expect(await w.store.getByQuery('cq_1')).toBeUndefined();
    // Built once by the save and once by the blocking rebuild, never after the drop.
    expect(w.built).toEqual(['q_trial', 'q_trial']);
    expect(w.dropped).toEqual(['q_trial']);
    await w.db.destroy();
  });

  it('a_queued_refresh_skips_a_dataset_deleted_while_it_waited', async () => {
    const w = await world();
    await w.catchUp();
    await w.service.saveForQuery('cq_1', 'select 1', 'refresh');
    await w.save('p-1');
    await w.catchUp();
    // After the refresh has listed what is out of date, the dataset is deleted ahead of it.
    // The deletion first checks for a dataset outside the queue (final review), so the refresh may build
    // once before it. What must hold: once both finish, the deletion has won and nothing brought it back.
    const list = w.store.list.bind(w.store);
    let removing: Promise<void> = Promise.resolve();
    (w.store as any).list = async () => { const rows = await list(); removing = w.service.removeForQuery('cq_1'); return rows; };
    await w.service.refreshDue();
    await removing;
    expect(await w.store.getByQuery('cq_1')).toBeUndefined();
    expect(await list()).toEqual([]);
    expect(w.dropped).toContain('q_refresh');
    await w.db.destroy();
  });
});

describe('query datasets: an edit or delete of a query with no dataset never waits for builds (final review)', () => {
  it('followQuery_and_removeForQuery_for_a_query_without_a_dataset_finish_while_a_build_is_running', async () => {
    const w = await world();
    await w.service.saveForQuery('cq_1', 'select 1', 'slow');
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    w.onBuild(() => gate);
    const rebuilding = w.service.rebuild('q_slow');
    await new Promise((r) => setTimeout(r, 10));
    const quick = await Promise.race([
      Promise.all([w.service.followQuery('cq_other', 'select 2', []), w.service.removeForQuery('cq_other')]).then(() => 'done'),
      new Promise((r) => setTimeout(() => r('waited'), 200)),
    ]);
    expect(quick).toBe('done');
    w.onBuild(null);
    release();
    await rebuilding;
    await w.db.destroy();
  });

  it('a_rule_breaking_edit_of_a_query_with_a_dataset_is_refused_without_waiting_for_builds', async () => {
    const w = await world();
    await w.service.saveForQuery('cq_1', 'select 1', 'slow');
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    w.onBuild(() => gate);
    const rebuilding = w.service.rebuild('q_slow');
    await new Promise((r) => setTimeout(r, 10));
    const outcome = await Promise.race([
      w.service.followQuery('cq_1', 'select 2', [{ id: 'from' }]).then(() => 'saved', (e: Error) => e.constructor.name),
      new Promise((r) => setTimeout(() => r('waited'), 200)),
    ]);
    expect(outcome).toBe('QueryDatasetRuleError');
    w.onBuild(null);
    release();
    await rebuilding;
    await w.db.destroy();
  });
});
