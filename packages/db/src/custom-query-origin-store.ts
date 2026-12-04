import type { Kysely } from 'kysely';
import type { InternalSchema } from './schema/internal';

/** Where saved queries came from, for the rule that only a query a person made can become a dataset
 *  (save a query as a dataset design, decision 9). */
export interface CustomQueryOriginStore {
  /** Records that pack `packId` created or replaced query `queryId`. A second pack replaces the first. */
  markFromPack(queryId: string, packId: string): Promise<void>;
  /** The ids of queries a pack put here, and of queries central manages (`managed_origin`). */
  origins(): Promise<{ packQueryIds: Set<string>; centralQueryIds: Set<string> }>;
}

export function createCustomQueryOriginStore(db: Kysely<InternalSchema>): CustomQueryOriginStore {
  return {
    async markFromPack(queryId, packId) {
      await db.insertInto('custom_query_packs').values({ query_id: queryId, pack_id: packId } as never)
        .onConflict((oc) => oc.column('query_id').doUpdateSet({ pack_id: packId } as never)).execute();
    },
    async origins() {
      const [packs, central] = await Promise.all([
        db.selectFrom('custom_query_packs').select('query_id').execute(),
        db.selectFrom('custom_queries').select('id').where('managed_origin' as never, '=', 'central' as never).execute(),
      ]);
      return {
        packQueryIds: new Set(packs.map((r) => String(r.query_id))),
        centralQueryIds: new Set(central.map((r) => String((r as { id: string }).id))),
      };
    },
  };
}
