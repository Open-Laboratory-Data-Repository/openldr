import type { Dashboard } from '../api';
import { randomId } from '@/lib/random-id';
import { exportDashboard as exportShared, importDashboard as importShared, uniqueName } from '@openldr/dashboards/pure';

// Dashboard JSON in and out lives in @openldr/dashboards, so the CLI's `dashboards export` and
// `dashboards import` read and write the same file the studio does.
export { uniqueName };

/** A fresh, non-default dashboard owned by no one, from an exported dashboard JSON. */
export function importDashboard(raw: unknown, existingNames: string[]): Dashboard {
  return importShared(raw, existingNames, randomId) as unknown as Dashboard;
}

/** A dashboard as portable JSON text, without the fields that belong to one install. */
export function exportDashboard(d: Dashboard): string {
  return exportShared(d as unknown as Parameters<typeof exportShared>[0]);
}
