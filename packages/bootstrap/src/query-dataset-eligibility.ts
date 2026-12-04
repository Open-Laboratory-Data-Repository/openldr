import type { Kysely } from 'kysely';
import { createCustomQueryOriginStore, type InternalSchema } from '@openldr/db';
import { SEED_QUERIES } from '@openldr/reporting';
import { DEFAULT_CONNECTOR_NAME } from './seed';

/** Why a saved query cannot become a dataset (save a query as a dataset design, decisions 2, 3, 9). */
export type QueryDatasetRefusal = 'parameters' | 'connector' | 'pack' | 'central' | 'builtin' | 'engine';

export interface QueryDatasetContext {
  /** The enabled connector named DEFAULT_CONNECTOR_NAME, or null when there is none. */
  warehouseConnectorId: string | null;
  engine: 'postgres' | 'mssql' | 'mysql';
  packQueryIds: Set<string>;
  centralQueryIds: Set<string>;
  /** Queries the install ships (SEED_QUERIES). An upgrade rewrites their SQL without a lock or a follow. */
  builtinQueryIds: Set<string>;
}

/** Whether `q` may become a dataset. Checked in this order, so the reason given is the one a person can
 *  do least about: the warehouse, then where the query came from, then its connector, then its
 *  parameters. */
export function queryDatasetEligibility(
  q: { id: string; connectorId: string; params: unknown[] },
  ctx: QueryDatasetContext,
): { ok: true } | { ok: false; reason: QueryDatasetRefusal } {
  if (ctx.engine !== 'postgres') return { ok: false, reason: 'engine' };
  if (ctx.centralQueryIds.has(q.id)) return { ok: false, reason: 'central' };
  if (ctx.packQueryIds.has(q.id)) return { ok: false, reason: 'pack' };
  if (ctx.builtinQueryIds.has(q.id)) return { ok: false, reason: 'builtin' };
  if (ctx.warehouseConnectorId === null || q.connectorId !== ctx.warehouseConnectorId) return { ok: false, reason: 'connector' };
  if (q.params.length > 0) return { ok: false, reason: 'parameters' };
  return { ok: true };
}

/** Loads the context `queryDatasetEligibility` needs, for the routes and the CLI alike. */
export async function loadQueryDatasetContext(deps: {
  internalDb: Kysely<InternalSchema>;
  connectors: { list(): Promise<{ id: string; name: string; enabled: boolean }[]> };
  targetStoreAdapter: string;
}): Promise<QueryDatasetContext> {
  const [connectors, origins] = await Promise.all([deps.connectors.list(), createCustomQueryOriginStore(deps.internalDb).origins()]);
  const engine = deps.targetStoreAdapter === 'mssql' ? 'mssql' : deps.targetStoreAdapter === 'mysql' ? 'mysql' : 'postgres';
  return {
    warehouseConnectorId: connectors.find((c) => c.name === DEFAULT_CONNECTOR_NAME && c.enabled)?.id ?? null,
    engine, packQueryIds: origins.packQueryIds, centralQueryIds: origins.centralQueryIds,
    builtinQueryIds: new Set(SEED_QUERIES.map((s) => s.id)),
  };
}
