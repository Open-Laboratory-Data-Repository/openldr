import { sqlAuthoringRefusal, type Dashboard, type DashboardStore } from '@openldr/dashboards';

export interface DashboardCreateDeps {
  store: Pick<DashboardStore, 'get' | 'create'>;
  /** The `dashboard.raw_sql` feature flag. */
  rawSqlEnabled: () => Promise<boolean>;
  /** The caller holds query.run, or is a local CLI run. Picking a dataset needs it (Y2, 2026-12-11). */
  mayChartDatasets: boolean;
}

export const DATASET_NEEDS_QUERY_RUN = 'charting a dataset needs the query.run capability';

export type DashboardCreateOutcome =
  | { ok: true; dashboard: Dashboard }
  | { ok: false; status: 400 | 403 | 409; error: string };

/**
 * Save a new dashboard, for POST /api/dashboards and `openldr dashboards import`. The input is
 * already parsed with DashboardSchema and carries its owner. With the `dashboard.raw_sql` flag off,
 * any SQL widget or filter options SQL is refused, because nothing of a new dashboard is vetted.
 * An id that exists is refused, and nothing of that dashboard is returned (review DS1).
 */
export async function createDashboard(deps: DashboardCreateDeps, input: Dashboard): Promise<DashboardCreateOutcome> {
  const refusal = sqlAuthoringRefusal(input, await deps.rawSqlEnabled(), new Set());
  if (refusal) return { ok: false, status: 400, error: refusal };
  // Nothing of a new dashboard is already stored, so every dataset widget in it is new.
  if (!deps.mayChartDatasets && input.widgets.some((w) => w.query.mode === 'dataset')) return { ok: false, status: 403, error: DATASET_NEEDS_QUERY_RUN };
  if (await deps.store.get(input.id)) return { ok: false, status: 409, error: 'a dashboard with this id exists' };
  // The store hands back the existing row on a conflict, which may be someone else's dashboard.
  const created = await deps.store.create(input);
  if ((created.ownerId ?? null) !== (input.ownerId ?? null)) return { ok: false, status: 409, error: 'a dashboard with this id exists' };
  return { ok: true, dashboard: created };
}
