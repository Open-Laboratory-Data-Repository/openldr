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
 * Why `raw` is not a dashboard export, or null when it looks like one. An export, ours or corlix's,
 * has a text `name` and a `widgets` list (which may be empty), and each widget is an object. Layout
 * and filters, when present, are lists. Without this check any JSON object would import as a blank
 * dashboard, because importDashboard fills in what is missing.
 */
export function dashboardFileProblem(raw: unknown): string | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return 'it does not hold one dashboard';
  const d = raw as Record<string, unknown>;
  if (typeof d.name !== 'string') return 'name: a dashboard export has a text name';
  if (!Array.isArray(d.widgets)) return 'widgets: a dashboard export has a list of widgets';
  const bad = d.widgets.findIndex((w) => w === null || typeof w !== 'object' || Array.isArray(w));
  if (bad >= 0) return `widgets.${bad}: each widget is an object`;
  for (const key of ['layout', 'filters'] as const) {
    if (d[key] !== undefined && !Array.isArray(d[key])) return `${key}: must be a list`;
  }
  return null;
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
