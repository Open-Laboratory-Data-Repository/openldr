import { describe, expect, it } from 'vitest';
import { makeMigratedDb } from './migrations/internal/test-helpers';
import { createWarehouseDatasetStore } from './warehouse-dataset-store';

async function world() {
  const db = await makeMigratedDb();
  return { db, store: createWarehouseDatasetStore(db as never) };
}

describe('warehouse dataset store (pack datasets, migration 131)', () => {
  it('saves_a_packs_datasets_in_order_and_lists_them_in_order', async () => {
    const { db, store } = await world();
    await store.replaceForPack('reports-zm', [{ name: 'zzz', sql: 'select 1' }, { name: 'aaa', sql: 'select 2', indexes: [['a'], ['b', 'c']] }]);
    const all = await store.list();
    expect(all.map((d) => d.name)).toEqual(['zzz', 'aaa']);
    expect(all[1]).toMatchObject({ ownerPack: 'reports-zm', sql: 'select 2', indexes: [['a'], ['b', 'c']], position: 1, builtAtSeq: null, builtAt: null, buildMs: null, rowCount: null, lastError: null });
    expect(all[0].indexes).toEqual([]);
    expect((await store.get('aaa'))?.sql).toBe('select 2');
    expect(await store.get('nope')).toBeUndefined();
    await db.destroy();
  });

  it('a_second_save_drops_what_the_pack_no_longer_lists_and_keeps_an_unchanged_ones_build', async () => {
    const { db, store } = await world();
    await store.replaceForPack('reports-zm', [{ name: 'keep', sql: 'select 1' }, { name: 'change', sql: 'select 2' }, { name: 'gone', sql: 'select 3' }]);
    for (const n of ['keep', 'change', 'gone']) await store.markBuilt(n, { seq: 40, ms: 1200, rows: 7 });
    // It names what the pack no longer lists, so the caller can drop those tables.
    expect(await store.replaceForPack('reports-zm', [{ name: 'change', sql: 'select 22' }, { name: 'keep', sql: 'select 1' }])).toEqual(['gone']);
    const all = await store.list();
    expect(all.map((d) => d.name)).toEqual(['change', 'keep']);
    expect(all[0]).toMatchObject({ sql: 'select 22', builtAtSeq: null, rowCount: null, buildMs: null, builtAt: null });
    expect(all[1]).toMatchObject({ builtAtSeq: 40, rowCount: 7, buildMs: 1200 });
    expect(all[1].builtAt).not.toBeNull();
    await db.destroy();
  });

  it('a_change_of_indexes_alone_clears_the_build', async () => {
    const { db, store } = await world();
    await store.replaceForPack('p', [{ name: 'abc', sql: 'select 1', indexes: [['a']] }]);
    await store.markBuilt('abc', { seq: 4, ms: 10, rows: 1 });
    await store.replaceForPack('p', [{ name: 'abc', sql: 'select 1', indexes: [['b']] }]);
    expect((await store.get('abc'))?.builtAtSeq).toBeNull();
    await db.destroy();
  });

  it('refuses_a_name_another_pack_owns_and_writes_nothing', async () => {
    const { db, store } = await world();
    await store.replaceForPack('reports-zm', [{ name: 'abc', sql: 'select 1' }]);
    await expect(store.replaceForPack('other-pack', [{ name: 'mine', sql: 'select 9' }, { name: 'abc', sql: 'select 2' }])).rejects.toThrow('dataset abc belongs to reports-zm');
    expect((await store.list()).map((d) => `${d.ownerPack}:${d.name}:${d.sql}`)).toEqual(['reports-zm:abc:select 1']);
    await db.destroy();
  });

  it('a_failure_keeps_the_last_build_and_a_build_clears_the_error', async () => {
    const { db, store } = await world();
    await store.replaceForPack('p', [{ name: 'abc', sql: 'select 1' }]);
    await store.markBuilt('abc', { seq: 4, ms: 10, rows: 3 });
    await store.markFailed('abc', 'relation "x" does not exist', 7);
    expect(await store.get('abc')).toMatchObject({ builtAtSeq: 4, rowCount: 3, lastError: 'relation "x" does not exist', failedAtSeq: 7 });
    await store.markBuilt('abc', { seq: 9, ms: 11, rows: 4 });
    expect(await store.get('abc')).toMatchObject({ builtAtSeq: 9, rowCount: 4, lastError: null, failedAtSeq: null });
    await db.destroy();
  });

  it('removes_one', async () => {
    const { db, store } = await world();
    await store.replaceForPack('p', [{ name: 'abc', sql: 'select 1' }, { name: 'abd', sql: 'select 2' }]);
    await store.remove('abc');
    expect((await store.list()).map((d) => d.name)).toEqual(['abd']);
    await db.destroy();
  });
});

describe('warehouse dataset store: datasets a saved query owns (migration 150)', () => {
  it('putForQuery_inserts_a_query_dataset_with_ownerPack_null_and_sourceQueryId_set', async () => {
    const { db, store } = await world();
    await store.putForQuery('cq_1', { name: 'q_orders', sql: 'select 1' });
    expect(await store.get('q_orders')).toMatchObject({ name: 'q_orders', ownerPack: null, sourceQueryId: 'cq_1', sql: 'select 1', builtAtSeq: null });
    await db.destroy();
  });

  it('putForQuery_with_new_sql_clears_the_build_and_with_the_same_sql_keeps_it', async () => {
    const { db, store } = await world();
    await store.putForQuery('cq_1', { name: 'q_orders', sql: 'select 1' });
    await store.markBuilt('q_orders', { seq: 5, ms: 10, rows: 2 });
    await store.putForQuery('cq_1', { name: 'q_orders', sql: 'select 1' });
    expect((await store.get('q_orders'))?.builtAtSeq).toBe(5);
    await store.putForQuery('cq_1', { name: 'q_orders', sql: 'select 2' });
    expect(await store.get('q_orders')).toMatchObject({ sql: 'select 2', builtAtSeq: null, rowCount: null });
    await db.destroy();
  });

  it('putForQuery_refuses_a_name_a_pack_owns_or_another_query_owns', async () => {
    const { db, store } = await world();
    await store.replaceForPack('reports-zm', [{ name: 'q_taken', sql: 'select 1' }]);
    await expect(store.putForQuery('cq_1', { name: 'q_taken', sql: 'select 2' })).rejects.toThrow('dataset q_taken belongs to reports-zm');
    await store.putForQuery('cq_2', { name: 'q_mine', sql: 'select 3' });
    await expect(store.putForQuery('cq_1', { name: 'q_mine', sql: 'select 4' })).rejects.toThrow('dataset q_mine belongs to query cq_2');
    await db.destroy();
  });

  it('replaceForPack_refuses_a_name_a_query_dataset_owns', async () => {
    const { db, store } = await world();
    await store.putForQuery('cq_1', { name: 'q_x', sql: 'select 1' });
    await expect(store.replaceForPack('p', [{ name: 'q_x', sql: 'select 2' }])).rejects.toThrow('dataset q_x belongs to query cq_1');
    await db.destroy();
  });

  it('getByQuery_finds_the_linked_row', async () => {
    const { db, store } = await world();
    await store.putForQuery('cq_1', { name: 'q_orders', sql: 'select 1' });
    expect((await store.getByQuery('cq_1'))?.name).toBe('q_orders');
    expect(await store.getByQuery('cq_9')).toBeUndefined();
    await db.destroy();
  });

  it('a_pack_save_leaves_query_datasets_alone', async () => {
    const { db, store } = await world();
    await store.putForQuery('cq_1', { name: 'q_orders', sql: 'select 1' });
    await store.replaceForPack('p', [{ name: 'abc', sql: 'select 2' }]);
    await store.replaceForPack('p', []);
    expect((await store.list()).map((d) => d.name)).toEqual(['q_orders']);
    await db.destroy();
  });
});

describe('warehouse dataset store: a query dataset changed under a save (Codex review of Task 1)', () => {
  it('an update that writes no row is not reported as saved: the name taken meanwhile gives the owner refusal', async () => {
    const { db, store } = await world();
    await store.putForQuery('first', { name: 'q_trial', sql: 'select 1' });
    // After the save has read its own row, another request removes it and claims the name.
    let selects = 0;
    let done = false;
    const hooked = (db as any).withPlugin({
      transformQuery: (args: any) => args.node,
      transformResult: async (args: any) => {
        if (!done && args.result.rows && 'source_query_id' in (args.result.rows[0] ?? { source_query_id: null })) {
          selects += 1;
          if (selects === 2) {
            done = true;
            await store.remove('q_trial');
            await store.putForQuery('second', { name: 'q_trial', sql: 'select 3' });
          }
        }
        return args.result;
      },
    });
    const racing = createWarehouseDatasetStore(hooked);
    await expect(racing.putForQuery('first', { name: 'q_trial', sql: 'select 2' })).rejects.toThrow('dataset q_trial belongs to query second');
    expect(await store.get('q_trial')).toMatchObject({ sourceQueryId: 'second', sql: 'select 3' });
    expect(done).toBe(true);
    await db.destroy();
  });
});

describe('warehouse dataset store: a build is recorded only against the definition it built', () => {
  it('markBuilt_and_markFailed_with_only_skip_a_row_whose_owner_or_sql_changed', async () => {
    const { db, store } = await world();
    await store.putForQuery('new', { name: 'q_trial', sql: 'select 2' });
    const old = { ownerPack: null, sourceQueryId: 'old', sql: 'select 1' };
    await store.markBuilt('q_trial', { seq: 9, ms: 5, rows: 1 }, old);
    await store.markFailed('q_trial', 'boom', 9, old);
    expect(await store.get('q_trial')).toMatchObject({ builtAtSeq: null, lastError: null });
    await store.markBuilt('q_trial', { seq: 9, ms: 5, rows: 1 }, { ownerPack: null, sourceQueryId: 'new', sql: 'select 2' });
    expect(await store.get('q_trial')).toMatchObject({ builtAtSeq: 9, rowCount: 1 });
    await db.destroy();
  });
});

describe('warehouse dataset store: updateForQuery never inserts', () => {
  it('updates_only_a_row_with_that_owner_and_name_that_is_not_being_deleted', async () => {
    const { db, store } = await world();
    expect(await store.updateForQuery('cq_1', 'q_x', 'select 2')).toBe(false);
    expect(await store.list()).toEqual([]);
    await store.putForQuery('cq_1', { name: 'q_x', sql: 'select 1' });
    expect(await store.updateForQuery('cq_1', 'q_other', 'select 2')).toBe(false);
    await store.markDeleting('q_x', { ownerPack: null, sourceQueryId: 'cq_1' }, true);
    expect(await store.updateForQuery('cq_1', 'q_x', 'select 2')).toBe(false);
    await store.markDeleting('q_x', { ownerPack: null, sourceQueryId: 'cq_1' }, false);
    expect(await store.updateForQuery('cq_1', 'q_x', 'select 2')).toBe(true);
    expect((await store.get('q_x'))?.sql).toBe('select 2');
    await db.destroy();
  });
});
