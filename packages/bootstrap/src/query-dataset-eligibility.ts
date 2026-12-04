/** Why a saved query cannot become a dataset (save a query as a dataset design, decisions 2, 3, 9). */
export type QueryDatasetRefusal = 'parameters' | 'connector' | 'pack' | 'central' | 'engine';

export interface QueryDatasetContext {
  /** The enabled connector named DEFAULT_CONNECTOR_NAME, or null when there is none. */
  warehouseConnectorId: string | null;
  engine: 'postgres' | 'mssql' | 'mysql';
  packQueryIds: Set<string>;
  centralQueryIds: Set<string>;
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
  if (ctx.warehouseConnectorId === null || q.connectorId !== ctx.warehouseConnectorId) return { ok: false, reason: 'connector' };
  if (q.params.length > 0) return { ok: false, reason: 'parameters' };
  return { ok: true };
}
