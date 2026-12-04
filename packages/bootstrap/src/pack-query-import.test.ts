import { describe, expect, it } from 'vitest';
import { makeMigratedDb } from '@openldr/db/testing';
import { createCustomQueryStore, createWarehouseDatasetStore } from '@openldr/db';
import { importPackQueries } from './pack-query-import';

const file = (group?: string) => ({
  format: 'openldr.custom-queries', version: 1, exportedAt: '2026-01-01T00:00:00Z',
  queries: [{ name: 'Requests by month', sql: 'select 1', params: [], ...(group ? { group } : {}) }],
});
const connectors = { list: async () => [{ id: 'wh', name: 'Target Warehouse (Postgres)' }] };

describe('a pack imports its queries and marks them in one transaction (Codex review of Task 2)', () => {
  it('imports_the_queries_and_marks_them_as_the_packs', async () => {
    const db = await makeMigratedDb();
    const out = await importPackQueries({ db: db as never, connectors }, file('reports-zm'), 'reports-zm');
    expect(out.changes).toHaveLength(1);
    expect(await db.selectFrom('custom_query_packs').select(['query_id', 'pack_id']).execute()).toEqual([{ query_id: out.changes[0]!.id, pack_id: 'reports-zm' }]);
    await db.destroy();
  });
});

describe('a pack never replaces a query that owns a dataset (Task 5)', () => {
  it('refuses_before_any_write_naming_the_query_and_its_dataset', async () => {
    const db = await makeMigratedDb();
    await createCustomQueryStore(db as never).create({ id: 'cq_mine', name: 'Requests by month', connectorId: 'wh', sql: 'select 9', params: [] });
    await createWarehouseDatasetStore(db as never).putForQuery('cq_mine', { name: 'q_monthly', sql: 'select 9' });
    await expect(importPackQueries({ db: db as never, connectors }, file('reports-zm'), 'reports-zm'))
      .rejects.toThrow('the saved query Requests by month has the dataset q_monthly; delete the dataset before installing this pack');
    expect((await createCustomQueryStore(db as never).get('cq_mine'))?.sql).toBe('select 9');
    expect(await db.selectFrom('custom_query_packs').select('query_id').execute()).toEqual([]);
    await db.destroy();
  });
});
