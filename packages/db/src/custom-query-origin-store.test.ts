import { describe, expect, it } from 'vitest';
import { makeMigratedDb } from './migrations/internal/test-helpers';
import { createCustomQueryOriginStore } from './custom-query-origin-store';

describe('where saved queries came from (migration 151)', () => {
  it('records_pack_queries_and_reads_central_ones_from_managed_origin', async () => {
    const db = await makeMigratedDb();
    const store = createCustomQueryOriginStore(db as never);
    for (const [id, origin] of [['cq_mine', null], ['cq_pack', null], ['cq_central', 'central']] as const) {
      await db.insertInto('custom_queries').values({ id, name: id, connector_id: 'c1', sql: 'select 1', params: '[]', managed_origin: origin } as never).execute();
    }
    await store.markFromPack('cq_pack', 'reports-zm');
    await store.markFromPack('cq_pack', 'reports-zm-2');
    const out = await store.origins();
    expect([...out.packQueryIds]).toEqual(['cq_pack']);
    expect([...out.centralQueryIds]).toEqual(['cq_central']);
    await db.destroy();
  });
});
