import { describe, expect, it } from 'vitest';
import { makeMigratedDbUpTo } from './test-helpers';
import { up } from './151_custom_query_packs';

// Packs installed before migration 151 left no mark on their queries. Their imports were audited with
// metadata { source: 'content-pack', pack: '<id>@<version>' } (content-pack-install.ts:187), so the
// migration reads the mark back from the audit log (Codex review of Task 2).
describe('151_custom_query_packs backfills packs installed before it', () => {
  it('marks_a_surviving_query_a_pack_created_or_replaced_and_leaves_a_persons_query', async () => {
    const db = await makeMigratedDbUpTo('150_query_datasets');
    for (const id of ['cq_pack', 'cq_replaced', 'cq_mine']) {
      await db.insertInto('custom_queries').values({ id, name: id, connector_id: 'c1', sql: 'select 1', params: '[]' } as never).execute();
    }
    const event = (id: string, action: string, entityId: string, metadata: unknown) => db.insertInto('audit_events').values({
      id, actor_type: 'user', actor_name: 'admin', action, entity_type: 'customQuery', entity_id: entityId, metadata: JSON.stringify(metadata),
    } as never).execute();
    await event('a1', 'customQuery.create', 'cq_pack', { source: 'content-pack', pack: 'reports-zm@0.1.2', step: 3 });
    await event('a2', 'customQuery.update', 'cq_replaced', { source: 'content-pack', pack: 'reports-mz@0.2.0', step: 1 });
    await event('a3', 'customQuery.create', 'cq_mine', null);
    await event('a4', 'customQuery.create', 'cq_gone', { source: 'content-pack', pack: 'reports-zm@0.1.2', step: 3 });
    await up(db);
    const rows = await db.selectFrom('custom_query_packs').select(['query_id', 'pack_id']).orderBy('query_id').execute();
    expect(rows).toEqual([{ query_id: 'cq_pack', pack_id: 'reports-zm' }, { query_id: 'cq_replaced', pack_id: 'reports-mz' }]);
    await db.destroy();
  });
});
