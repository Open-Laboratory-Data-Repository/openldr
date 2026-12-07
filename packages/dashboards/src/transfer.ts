// Dashboard JSON in and out, the same for the studio's Export and Import and for the CLI's
// `dashboards export` and `dashboards import`. Browser-safe: no database or driver imports.
import type { Dashboard, WidgetConfig, WidgetQuery, WidgetVariableDef } from './types';

// A dashboard exported by corlix (or this app) carries widgets in one of two shapes:
//  - native:  { ..., query: WidgetQuery }
//  - corlix:  { ..., dataSourceId: 'custom-sql', params: { sql, variables, variableBindings } }
// Import turns both into the native `query` shape.
interface ImportedWidget {
  id: string;
  type: string;
  title: string;
  query?: WidgetQuery;
  dataSourceId?: string;
  params?: { sql?: string; variables?: Record<string, WidgetVariableDef>; variableBindings?: Record<string, string> };
  refreshIntervalSec?: number;
  visual?: Record<string, unknown>;
}
interface ImportedDashboard {
  name?: string;
  layout?: unknown[];
  widgets?: ImportedWidget[];
  filters?: unknown[];
  refreshIntervalSec?: number;
}

/** Append " (2)", " (3)", and so on to `name` until it no longer matches one in `existing`. */
export function uniqueName(name: string, existing: string[]): string {
  if (!existing.includes(name)) return name;
  for (let n = 2; ; n++) {
    const candidate = `${name} (${n})`;
    if (!existing.includes(candidate)) return candidate;
  }
}

function toWidget(w: ImportedWidget): WidgetConfig {
  const query: WidgetQuery = w.query
    ? w.query
    : {
        mode: 'sql',
        sql: w.params?.sql ?? '',
        ...(w.params?.variables ? { variables: w.params.variables } : {}),
        ...(w.params?.variableBindings ? { variableBindings: w.params.variableBindings } : {}),
      };
  return {
    id: w.id,
    type: w.type,
    title: w.title,
    query,
    refreshIntervalSec: w.refreshIntervalSec ?? 0,
    visual: w.visual ?? {},
  } as WidgetConfig;
}

/**
 * Turn an imported dashboard JSON into a fresh, non-default dashboard owned by no one. Corlix
 * `dataSourceId`/`params` widgets become native SQL queries, and the name is made unique against
 * `existingNames`. `newId` makes the dashboard's id. The result is not checked: the caller parses
 * it with DashboardSchema before saving, as the create route does.
 */
export function importDashboard(raw: unknown, existingNames: string[], newId: () => string): Dashboard {
  const d = (raw ?? {}) as ImportedDashboard;
  return {
    id: newId(),
    ownerId: null,
    name: uniqueName(d.name?.trim() || 'Imported dashboard', existingNames),
    layout: (d.layout ?? []) as Dashboard['layout'],
    widgets: (d.widgets ?? []).map(toWidget),
    filters: (d.filters ?? []) as Dashboard['filters'],
    refreshIntervalSec: d.refreshIntervalSec ?? 0,
    isDefault: false,
  } as Dashboard;
}

/** A dashboard as portable JSON text, without the fields that belong to one install. */
export function exportDashboard(d: Pick<Dashboard, 'name' | 'layout' | 'widgets' | 'filters' | 'refreshIntervalSec'>): string {
  const portable = {
    name: d.name,
    layout: d.layout,
    widgets: d.widgets,
    filters: d.filters,
    refreshIntervalSec: d.refreshIntervalSec,
  };
  return JSON.stringify(portable, null, 2);
}
