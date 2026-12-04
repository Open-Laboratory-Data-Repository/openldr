import type { Kysely } from 'kysely';
import { createCustomQueryGroupStore, createCustomQueryOriginStore, createCustomQueryStore, createWarehouseDatasetStore, type InternalSchema } from '@openldr/db';
import type { PackQueryChange } from './content-pack-install';
import { importCustomQueries } from './custom-query-transfer';

/**
 * A content pack's query step: imports the file with replace, and marks each created or replaced query
 * as the pack `packId`'s, in one transaction. A failure part way leaves neither a query nor a mark, and
 * no other connection sees a pack's query before its mark (Codex review of Task 2).
 */
/** The query names a query file lists; the file is checked again by the import itself. */
function namesInFile(file: unknown): string[] {
  const queries = (file as { queries?: unknown } | null)?.queries;
  return Array.isArray(queries) ? queries.map((q) => String((q as { name?: unknown })?.name ?? '')).filter(Boolean) : [];
}

export async function importPackQueries(
  deps: {
    db: Kysely<InternalSchema>;
    connectors: { list(): Promise<{ id: string; name: string }[]> };
    /** Holds the per-query locks a dataset save takes, for these query ids, while `fn` runs. Absent in
     *  a test with no other process. */
    lockQueries?: <T>(queryIds: string[], fn: () => Promise<T>) => Promise<T>;
  },
  file: unknown,
  packId: string,
): Promise<{ changes: PackQueryChange[] }> {
  // The queries this pack would replace are locked first, as a dataset save locks its query, so a save
  // in progress finishes before the ownership check below and a save cannot start during the install
  // (Codex review of Task 5).
  const names = namesInFile(file);
  const lockedIds = (await createCustomQueryStore(deps.db).list()).filter((q) => names.includes(q.name)).map((q) => q.id);
  const install = () => deps.db.transaction().execute(async (trx) => {
    const customQueries = createCustomQueryStore(trx);
    const origins = createCustomQueryOriginStore(trx);
    // Read the rows first, so a replace can be audited with the SQL it overwrote.
    const beforeByName = new Map((await customQueries.list()).map((q) => [q.name, q]));
    // A pack's queries cannot own a dataset. A query of the same name a person saved as a dataset is
    // not replaced: the pack stops before any write and says which (Task 5).
    const owners = createWarehouseDatasetStore(trx);
    for (const name of names) {
      const hit = beforeByName.get(name);
      // A query of that name made after the locks were taken is not covered by them: stop, nothing written.
      if (hit && !lockedIds.includes(hit.id)) throw new Error(`the saved query ${hit.name} changed during the install; install the pack again`);
      const owned = hit ? await owners.getByQuery(hit.id) : undefined;
      if (hit && owned) throw new Error(`the saved query ${hit.name} has the dataset ${owned.name}; delete the dataset before installing this pack`);
    }
    const result = await importCustomQueries(
      { customQueries, customQueryGroups: createCustomQueryGroupStore(trx), connectors: deps.connectors }, file,
      // Bound to the ids checked above: a query of a listed name made or changed since stops the install.
      { replace: true, expect: new Map(names.map((n) => [n, beforeByName.get(n)?.id ?? null])) });
    const changes: PackQueryChange[] = [];
    for (const r of result.results) {
      if (r.outcome !== 'created' && r.outcome !== 'replaced') continue;
      // Recorded so the query is never offered as a dataset: a later version of the pack can change it.
      await origins.markFromPack(r.id, packId);
      changes.push({
        id: r.id,
        outcome: r.outcome === 'created' ? 'created' : 'replaced',
        before: beforeByName.get(r.name) ?? null,
        after: await customQueries.get(r.id),
      });
    }
    return { changes };
  });
  return deps.lockQueries ? deps.lockQueries(lockedIds, install) : install();
}
