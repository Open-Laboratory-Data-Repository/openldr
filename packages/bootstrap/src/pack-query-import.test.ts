import { describe, expect, it } from 'vitest';
import { makeMigratedDb } from '@openldr/db/testing';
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
