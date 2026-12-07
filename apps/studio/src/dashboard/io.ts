import type { Dashboard } from '../api';
import { randomId } from '@/lib/random-id';
import { dashboardFileProblem, exportDashboard as exportShared, importDashboard as importShared, uniqueName } from '@openldr/dashboards/pure';

// Dashboard JSON in and out lives in @openldr/dashboards, so the CLI's `dashboards export` and
// `dashboards import` read and write the same file the studio does.
export { uniqueName };

/** A fresh, non-default dashboard owned by no one, from an exported dashboard JSON. Throws when the
 *  JSON is not a dashboard export, as `openldr dashboards import` refuses it, so another JSON file
 *  never becomes an empty dashboard. */
export function importDashboard(raw: unknown, existingNames: string[]): Dashboard {
  const problem = dashboardFileProblem(raw);
  if (problem) throw new Error(`not a dashboard export: ${problem}`);
  return importShared(raw, existingNames, randomId) as unknown as Dashboard;
}

/** A dashboard as portable JSON text, without the fields that belong to one install. */
export function exportDashboard(d: Dashboard): string {
  return exportShared(d as unknown as Parameters<typeof exportShared>[0]);
}
