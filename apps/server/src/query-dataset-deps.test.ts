import { describe, expect, it } from 'vitest';
import { makeMigratedDb } from '@openldr/db/testing';
import { createCustomQueryOriginStore } from '@openldr/db';
import { DEFAULT_CONNECTOR_NAME } from '@openldr/bootstrap';
import { queryDatasetDeps } from './query-dataset-deps';

describe('the server wiring for saved-query datasets', () => {
  it('states_give_each_query_its_dataset_and_the_reason_the_others_may_not_have_one', async () => {
    const db = await makeMigratedDb();
    await createCustomQueryOriginStore(db as never).markFromPack('cq_pack', 'reports-zm');
    const calls: string[] = [];
    const deps = queryDatasetDeps({
      internalDb: db as never,
      connectors: { list: async () => [{ id: 'wh', name: DEFAULT_CONNECTOR_NAME, enabled: true }, { id: 'src', name: 'Source', enabled: true }] } as never,
      cfg: { TARGET_STORE_ADAPTER: 'pg' } as never,
      warehouseDatasets: {
        list: async () => [{ name: 'q_mine', sourceQueryId: 'cq_mine', deleting: false }, { name: 'q_going', sourceQueryId: 'cq_going', deleting: true }],
        saveForQuery: async (q: string, s: string, n: string) => { calls.push(`save ${q} ${s} ${n}`); return { name: `q_${n}`, ok: true }; },
        followQuery: async (q: string) => { calls.push(`follow ${q}`); },
        removeForQuery: async (q: string) => { calls.push(`remove ${q}`); },
      } as never,
    });
    const q = (id: string, connectorId = 'wh', params: unknown[] = []) => ({ id, name: id, connectorId, sql: 'select 1', params }) as never;
    const states = await deps.states([q('cq_mine'), q('cq_going'), q('cq_pack'), q('cq_src', 'src'), q('cq_params', 'wh', [{ id: 'from' }])]);
    expect(Object.fromEntries(states)).toEqual({
      cq_mine: { dataset: 'q_mine', refusal: null },
      cq_going: { dataset: null, refusal: null },
      cq_pack: { dataset: null, refusal: 'pack' },
      cq_src: { dataset: null, refusal: 'connector' },
      cq_params: { dataset: null, refusal: 'parameters' },
    });
    expect(await deps.refusal(q('cq_pack'))).toBe('pack');
    await deps.save('cq_mine', 'select 1', 'orders');
    await deps.follow('cq_mine', 'select 2', []);
    await deps.remove('cq_mine');
    expect(calls).toEqual(['save cq_mine select 1 orders', 'follow cq_mine', 'remove cq_mine']);
    await db.destroy();
  });
});
