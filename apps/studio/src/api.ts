import { getAccessToken, isAuthEnforced, notifyUnauthorized } from './auth/token';
import i18n from './i18n';
import type { PluginBrokerOp, PluginRpcResult } from '@openldr/plugin-ui-sdk';
import type { ReportDesign } from '@openldr/report-designer/pure';
// Browser-safe subpath — no kysely/pg. Same seam FacilityDialog.tsx already imports
// CORE_FACILITY_KEYS through; see the re-export comment further down for why the level list
// itself now comes from here too instead of being hand-duplicated.
import type { FacilityAdminLevel } from '@openldr/db/facility-answers';
// Task 4 (scale): the per-row mapping/projection health union `list()` now derives
// (facility-registry-store.ts). `import type` only — TS elides a type-only import entirely, so
// this never actually pulls @openldr/db's root module (kysely/pg and friends) into the browser
// bundle, the same guarantee the facility-answers subpath above exists to give at the value level.
// Aliased on import: this file already has its own unrelated `FacilityHealth` interface further
// down (Task 11's report-dimension chip shape, from GET /api/facilities/health) — same name,
// completely different concept, and that one is already widely imported by name elsewhere in the
// app, so the newcomer is the one that takes the alias rather than forcing a rename through every
// existing caller.
import type { FacilityHealth as FacilityRowHealth } from '@openldr/db';
import type { ParsedFilter, ParsedSort } from '@openldr/table-query';
import type { CodeSuggestion, MapTarget, StarterPack, StarterPackWithEntries } from '@openldr/forms/pure';

/** Routes the server answers WITHOUT a bearer token. Mirrors the public-path checks at the top of
 *  the `onRequest` hook in `apps/server/src/auth-plugin.ts` — keep the two in step.
 *
 *  The list deliberately errs towards "public": misclassifying a protected path as public here
 *  only falls back to the previous behaviour (send it, take the 401), whereas the reverse would
 *  short-circuit a call the server would happily have answered. */
function isPublicApiPath(path: string): boolean {
  // /health and the static SPA are not under /api at all.
  if (path !== '/api' && !path.startsWith('/api/')) return true;
  // The SPA reads OIDC settings here before it has a token — must never be short-circuited.
  if (path === '/api/config') return true;
  // Webhook triggers and sync push authenticate via their own per-route secret, not a session.
  if (path.startsWith('/api/workflows/hooks/')) return true;
  if (path.startsWith('/api/sync/')) return true;
  return false;
}

/** Path component of any `fetch` input form (relative string, absolute string, URL, Request). */
function apiPathOf(input: RequestInfo | URL): string {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const base = globalThis.location?.origin ?? 'http://localhost';
  try {
    return new URL(raw, base).pathname;
  } catch {
    return raw.split('?')[0];
  }
}

/** fetch wrapper that attaches the bearer token when one is present. */
export async function authFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const token = getAccessToken();
  let res: Response;
  if (!token) {
    // We hold no credential to offer. When the server enforces auth, sending the request anyway is
    // a guaranteed 401 that ALSO writes an `auth.failed`/`missing` row via auth-plugin.ts — and
    // because NotificationBell polls every 45s, a tab whose token has lapsed manufactures the very
    // "Authentication failure" notification the bell then shows, once per throttle window, forever.
    // A client that knows it is unauthenticated must not generate a security audit event.
    //
    // Answer locally instead: same status and body the server sends (auth-plugin.ts), and the same
    // notifyUnauthorized() re-login trigger, minus the request and the audit row.
    //
    // Gated on isAuthEnforced() because under AUTH_DEV_BYPASS the server injects the dev actor for
    // exactly these token-less requests — short-circuiting there would break the whole dev mode.
    if (isAuthEnforced() && !isPublicApiPath(apiPathOf(input))) {
      notifyUnauthorized();
      return new Response(JSON.stringify({ error: 'authentication required' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      });
    }
    res = init !== undefined ? await fetch(input, init) : await fetch(input);
  } else {
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${token}`);
    res = await fetch(input, { ...init, headers });
  }
  // A 401 means the session expired or was invalidated (silent-renew failed / SSO ended). Notify
  // the auth layer to re-trigger login instead of surfacing raw "authentication required" errors
  // on every page/widget. Public endpoints (/api/config, /health) return 200, so this won't fire
  // during the pre-login bootstrap.
  if (res.status === 401) notifyUnauthorized();
  return res;
}

/** A report's category is a free-form id into the editable report-category list
 *  (see reports/reportCategoriesApi.ts). Was previously a hardcoded enum. */
export type ReportCategory = string;
export interface ReportParamMeta {
  id: string;
  label: string;
  type: 'daterange' | 'select' | 'text';
  required: boolean;
  optionsKey?: string;
  help?: string;
  /** Declared shape of the run value. Enforced SERVER-side (a violation comes back as a 400 with
   *  code RP0004 naming the field); published here so a client can echo the same rule. */
  format?: 'timezone-no-signed-offset' | 'year-month';
  /** Example text for the empty box. Absent ⇒ falls back to the label, as before. */
  placeholder?: string;
}
export interface ReportMetricMeta {
  id: string;
  label: string;
  type: 'count' | 'sum' | 'avg' | 'pct';
  column?: string;
  match?: string;
}
export interface ReportSummary {
  id: string;
  name: string;
  description: string;
  category: ReportCategory;
  parameters: ReportParamMeta[];
  summaryMetrics?: ReportMetricMeta[];
  /** 'catalog' = built-in report; 'design' = a report record linking a report-designer template +
   *  query. Absent ⇒ catalog. */
  source?: 'catalog' | 'design';
  /** For source==='design': the linked report-designer template id, for the "Edit template" deep-link. */
  designId?: string;
}
export interface ChartHint {
  type: 'bar' | 'line' | 'pie' | 'stat';
  x?: string; y?: string; series?: string; label?: string; value?: string;
}
export interface ReportColumn { key: string; label: string; kind: 'string' | 'number' | 'percent' | 'date' }
export interface ReportResult {
  columns: ReportColumn[];
  rows: Record<string, unknown>[];
  chart: ChartHint;
  meta: { generatedAt: string; rowCount: number };
}

export async function fetchReports(): Promise<ReportSummary[]> {
  const res = await authFetch('/api/reports');
  if (!res.ok) throw new Error(`reports list failed: ${res.status}`);
  return res.json() as Promise<ReportSummary[]>;
}

export async function fetchReport(id: string, params: Record<string, string> = {}): Promise<ReportResult> {
  const qs = new URLSearchParams(params).toString();
  const res = await authFetch(`/api/reports/${id}${qs ? `?${qs}` : ''}`);
  // Surface the server's own reason (+ code + correlationId) rather than the bare status. Running a
  // report is the one call an operator makes constantly and the one most likely to fail on THEIR
  // input (an unpicked date range); "report r-amr-antibiogram failed: 500" told them nothing and
  // made a plain client mistake indistinguishable from an outage.
  return okJson<ReportResult>(res, `report ${id}`);
}

/** One choice in a report parameter's select. `value` is what the query filters on; `label` is
 *  what the operator reads. They differ deliberately: five DISA facility codes all display as
 *  "Aga Khan" in different districts, so a name-valued dropdown would silently merge them. */
export interface ReportParamOption { value: string; label: string; }

export async function fetchReportOptions(id: string): Promise<Record<string, ReportParamOption[]>> {
  const res = await authFetch(`/api/reports/${encodeURIComponent(id)}/options`);
  if (!res.ok) throw new Error(`report options ${id} failed: ${res.status}`);
  return res.json() as Promise<Record<string, ReportParamOption[]>>;
}

export async function fetchReportPdf(id: string, params: Record<string, string> = {}): Promise<Blob> {
  // The operator's current language, so a French session prints the design's French text where the
  // design carries one. Set FIRST so a report that declares its own `lang` parameter overwrites it
  // and keeps working (the server makes the same call — see `splitLang` in @openldr/bootstrap).
  const qs = new URLSearchParams({ lang: i18n.language || 'en', ...params }).toString();
  const res = await authFetch(`/api/reports/${encodeURIComponent(id)}.pdf${qs ? `?${qs}` : ''}`);
  // Same coded-error surfacing as okJson (errorDetail + formatApiError below), just without the
  // res.json() success path — a PDF response body is a Blob, not JSON, so okJson itself can't be
  // reused here. On success this is unchanged: still res.blob(), still a Blob.
  if (!res.ok) throw new Error(formatApiError(`report pdf ${id}`, await errorDetail(res)));
  return res.blob();
}

export function csvUrl(id: string, params: Record<string, string> = {}): string {
  const qs = new URLSearchParams(params).toString();
  return `/api/reports/${id}.csv${qs ? `?${qs}` : ''}`;
}

export interface ReportRun {
  id: string;
  reportId: string;
  reportName: string;
  format: 'preview' | 'csv' | 'pdf' | 'xlsx';
  params: Record<string, string>;
  rowCount: number | null;
  userName: string | null;
  createdAt: string;
}

export async function logReportRun(
  id: string,
  body: { format: ReportRun['format']; rowCount?: number | null; params?: Record<string, string> },
): Promise<void> {
  try {
    await authFetch(`/api/reports/${encodeURIComponent(id)}/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    // Fire-and-forget: logging must never block the user's action.
  }
}

export async function fetchReportRuns(
  opts: { reportId?: string; limit?: number; offset?: number } = {},
): Promise<{ runs: ReportRun[]; total: number }> {
  const qs = new URLSearchParams();
  if (opts.reportId) qs.set('reportId', opts.reportId);
  if (opts.limit != null) qs.set('limit', String(opts.limit));
  if (opts.offset != null) qs.set('offset', String(opts.offset));
  const q = qs.toString();
  const res = await authFetch(`/api/reports/runs${q ? `?${q}` : ''}`);
  if (!res.ok) throw new Error(`report runs failed: ${res.status}`);
  return res.json() as Promise<{ runs: ReportRun[]; total: number }>;
}

export async function downloadReportCsv(id: string, params: Record<string, string> = {}): Promise<void> {
  const qs = new URLSearchParams(params).toString();
  const res = await authFetch(`/api/reports/${encodeURIComponent(id)}.csv${qs ? `?${qs}` : ''}`);
  if (!res.ok) throw new Error(formatApiError(`report csv ${id}`, await errorDetail(res)));
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${id}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ── Report schedule types & API client ───────────────────────────────────────

export interface ReportSchedule {
  id: string;
  reportId: string;
  params: Record<string, string>;
  frequency: 'daily' | 'weekly' | 'monthly' | 'quarterly';
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  outputFormat: 'csv' | 'xlsx' | 'pdf';
  enabled: boolean;
  lastRunAt: string | null;
  nextDueAt: string | null;
  createdBy: string | null;
  /** Local hour 0 to 23 in `timeZone`. */
  runHour: number;
  /** IANA zone name, such as Africa/Maputo. */
  timeZone: string;
}
export interface ReportScheduleRun {
  id: string;
  scheduleId: string;
  reportId: string;
  reportName: string;
  runAt: string;
  periodStart: string | null;
  periodEnd: string | null;
  outputFormat: string;
  objectKey: string | null;
  byteSize: number | null;
  rowCount: number | null;
  status: 'running' | 'success' | 'failed';
  errorMessage: string | null;
  /** The due time a scheduled run covered; null for a run started by hand. */
  dueAt?: string | null;
}
export interface ScheduleInput {
  frequency: ReportSchedule['frequency'];
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  outputFormat: ReportSchedule['outputFormat'];
  params?: Record<string, string>;
  runHour?: number;
  timeZone?: string;
}

export async function fetchSchedules(
  reportId: string,
  opts: { limit?: number; offset?: number } = {},
): Promise<{ schedules: ReportSchedule[]; total: number }> {
  const qs = new URLSearchParams();
  if (opts.limit != null) qs.set('limit', String(opts.limit));
  if (opts.offset != null) qs.set('offset', String(opts.offset));
  const q = qs.toString();
  const res = await authFetch(`/api/reports/${encodeURIComponent(reportId)}/schedules${q ? `?${q}` : ''}`);
  if (!res.ok) throw new Error(`schedules ${reportId} failed: ${res.status}`);
  return res.json() as Promise<{ schedules: ReportSchedule[]; total: number }>;
}
export async function createSchedule(reportId: string, body: ScheduleInput): Promise<ReportSchedule> {
  const res = await authFetch(`/api/reports/${encodeURIComponent(reportId)}/schedules`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`create schedule failed: ${res.status}`);
  return res.json() as Promise<ReportSchedule>;
}
export async function updateSchedule(sid: string, patch: Partial<ScheduleInput> & { enabled?: boolean }): Promise<ReportSchedule> {
  const res = await authFetch(`/api/reports/schedules/${encodeURIComponent(sid)}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error(`update schedule failed: ${res.status}`);
  return res.json() as Promise<ReportSchedule>;
}
export async function deleteSchedule(sid: string): Promise<void> {
  const res = await authFetch(`/api/reports/schedules/${encodeURIComponent(sid)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`delete schedule failed: ${res.status}`);
}
export async function runScheduleNow(sid: string): Promise<void> {
  const res = await authFetch(`/api/reports/schedules/${encodeURIComponent(sid)}/run`, { method: 'POST' });
  if (!res.ok) throw new Error(`run schedule failed: ${res.status}`);
}
export async function fetchScheduleRuns(
  opts: { reportId?: string; scheduleId?: string; limit?: number; offset?: number } = {},
): Promise<{ runs: ReportScheduleRun[]; total: number }> {
  const qs = new URLSearchParams();
  if (opts.reportId) qs.set('reportId', opts.reportId);
  if (opts.scheduleId) qs.set('scheduleId', opts.scheduleId);
  if (opts.limit != null) qs.set('limit', String(opts.limit));
  if (opts.offset != null) qs.set('offset', String(opts.offset));
  const q = qs.toString();
  const res = await authFetch(`/api/reports/schedule-runs${q ? `?${q}` : ''}`);
  if (!res.ok) throw new Error(`schedule runs failed: ${res.status}`);
  return res.json() as Promise<{ runs: ReportScheduleRun[]; total: number }>;
}
export async function downloadScheduleRun(runId: string): Promise<void> {
  const res = await authFetch(`/api/reports/schedule-runs/${encodeURIComponent(runId)}/download`);
  if (!res.ok) throw new Error(`download schedule run failed: ${res.status}`);
  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') ?? '';
  const m = /filename="?([^"]+)"?/.exec(cd);
  const filename = m?.[1] ?? runId;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ── Dashboard types & API client ──────────────────────────────────────────────

export interface WidgetVariableDef {
  type: 'text' | 'number' | 'date' | 'date-range';
  label: string;
  options?: string[];
  optionsSql?: string;
  defaultValue?: string | number | null;
  defaultRange?: { from: string; to: string } | null;
}

export interface ConditionRule { kind: 'rule'; dimension: string; op: string; value: unknown }
export interface ConditionGroup { kind: 'group'; combinator: 'and' | 'or'; children: (ConditionRule | ConditionGroup)[] }

export type CustomColumnOperand =
  | { type: 'field'; dimension: string }
  | { type: 'string'; value: string }
  | { type: 'number'; value: number };
export type CustomColumnExpr =
  | { kind: 'concat'; parts: CustomColumnOperand[] }
  | { kind: 'arithmetic'; op: '+' | '-' | '*' | '/'; left: CustomColumnOperand; right: CustomColumnOperand };
export interface CustomColumn { key: string; label: string; expr: CustomColumnExpr }

export interface UserJoin { id: string; table: string; left: string; right: string; label?: string }
export interface ClientJoinableTable { table: string; label: string; columns: string[]; primaryKeys: string[]; allColumns: string[] }

export type WidgetQuery =
  | { mode: 'builder'; model: string;
      metric?: { key: string; label?: string; agg: string; column?: string; where?: { dimension: string; op: string; value: unknown }[]; derived?: { numerator: string; denominator: string; scale: number; decimals: number } };
      metrics?: { key: string; label?: string; agg: string; column?: string; where?: { dimension: string; op: string; value: unknown }[]; derived?: { numerator: string; denominator: string; scale: number; decimals: number } }[];
      dimension?: { key: string; grain?: string; reference?: string }; breakdown?: { key: string }; filters: { dimension: string; op: string; value: unknown }[];
      filterTree?: ConditionGroup;
      limit?: number;
      adhocDimensions?: { key: string; label: string; join: string; column: string; kind: 'string' | 'date' | 'number' }[];
      customColumns?: CustomColumn[];
      userJoins?: UserJoin[];
      variableBindings?: Record<string, string> }
  | { mode: 'sql'; sql: string; variableBindings?: Record<string, string>; variables?: Record<string, WidgetVariableDef>;
      values?: Record<string, string | number | null | { from: string; to: string }> }
  | { mode: 'dataset'; dataset: string; label: string; values: string[] };

export interface WidgetConfig {
  id: string; type: string; title: string; query: WidgetQuery; refreshIntervalSec: number; visual: Record<string, unknown>;
}
export interface LayoutItem { i: string; x: number; y: number; w: number; h: number; minW?: number; minH?: number }
export interface DashboardFilterDef { id: string; label: string; type: 'text' | 'number' | 'date' | 'date-range'; defaultValue?: string | number | null; defaultRange?: { from: string; to: string } | null; options?: string[]; optionsSql?: string }
export interface Dashboard {
  id: string; ownerId: string | null; name: string; layout: LayoutItem[]; widgets: WidgetConfig[];
  filters: DashboardFilterDef[]; refreshIntervalSec: number; isDefault: boolean; createdAt?: string; updatedAt?: string;
}
export interface ModelDimension { key: string; label: string; column: string; kind: 'string' | 'date' | 'number'; dateGrain?: string[]; compute?: { kind: 'age-band'; bands: { maxAge: number; label: string }[]; openEndedLabel: string; unknownLabel: string }; join?: string }
export interface ModelMetric { key: string; label: string; agg: string; column?: string }
export interface ClientOptionalJoin { alias: string; label: string; left: string; right: string; exposableColumns: string[] }
export interface QueryModel { id: string; label: string; dimensions: ModelDimension[]; metrics: ModelMetric[]; optionalJoins?: ClientOptionalJoin[]; tableColumns: string[] }

const json = (body: unknown) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export async function listModels(): Promise<QueryModel[]> {
  return authFetch('/api/dashboards/models').then((r) => okJson<QueryModel[]>(r, 'load models'));
}
/** A built dataset and its columns, for a widget from a dataset (Y2). */
export interface DashboardDataset { name: string; columns: { name: string; type: string }[] }
/** Datasets the widget editor may chart. Empty when the server refuses (no query.run), so the editor
 *  simply does not offer the Dataset source. */
export async function fetchDashboardDatasets(): Promise<DashboardDataset[]> {
  return authFetch('/api/dashboards/datasets').then((r) => okJson<DashboardDataset[]>(r, 'load datasets')).catch(() => []);
}
export async function fetchJoinableTables(): Promise<ClientJoinableTable[]> {
  return authFetch('/api/dashboards/joinable-tables').then((r) => okJson<ClientJoinableTable[]>(r, 'load joinable tables'));
}
/** A widget refused because of the caller's data limit (roles part 3): SQL, or a model with no
 *  facility link. The widget says "Not available with your data limit" instead of an error. */
export class DataLimitError extends Error {
  constructor() { super('Not available with your data limit'); this.name = 'DataLimitError'; }
}
async function widgetJson<T>(r: Response, what: string): Promise<T> {
  if (r.status === 403) {
    const body = await r.clone().json().catch(() => null) as { code?: unknown } | null;
    if (body?.code === 'data_limit') throw new DataLimitError();
  }
  return okJson<T>(r, what);
}
/** Run one saved widget of a dashboard the person may see. The server builds the query from the stored
 *  widget; only the dashboard's filter values go up (roles part 2, "Also lock the data"). */
export async function runSavedWidget(dashboardId: string, widgetId: string, filterValues: Record<string, unknown>, signal?: AbortSignal): Promise<ReportResult> {
  return authFetch(`/api/dashboards/${encodeURIComponent(dashboardId)}/widgets/${encodeURIComponent(widgetId)}/query`, { ...json({ filterValues }), signal })
    .then((r) => widgetJson<ReportResult>(r, 'run widget'));
}
/** A saved dashboard filter's option list. */
export async function savedFilterOptions(dashboardId: string, filterId: string): Promise<ReportResult> {
  return authFetch(`/api/dashboards/${encodeURIComponent(dashboardId)}/filters/${encodeURIComponent(filterId)}/options`, json({}))
    .then((r) => okJson<ReportResult>(r, 'filter options'));
}
/** Who a dashboard is shared with, with every role's name, and whether the caller may change it. */
export interface DashboardShare { roles: string[]; choices: Array<{ id: string; slug: string; name: string }>; mayShare: boolean }
export const getDashboardShare = (id: string): Promise<DashboardShare> => apiGet(`/api/dashboards/${encodeURIComponent(id)}/share`, 'get dashboard share');
export const setDashboardShare = (id: string, roles: string[]): Promise<{ roles: string[] }> =>
  authFetch(`/api/dashboards/${encodeURIComponent(id)}/share`, jbody({ roles }, 'PUT')).then((r) => okJson<{ roles: string[] }>(r, 'share dashboard'));
export async function runWidgetQuery(q: WidgetQuery, signal?: AbortSignal): Promise<ReportResult> {
  return authFetch('/api/dashboards/query', { ...json(q), signal }).then((r) => widgetJson<ReportResult>(r, 'run query'));
}
/** Builder→SQL eject: compile a builder-mode query to its SQL text (display-only; never executed as returned). */
export async function compileBuilderToSql(q: Extract<WidgetQuery, { mode: 'builder' }>): Promise<string> {
  return authFetch('/api/dashboards/compile-sql', json(q))
    .then((r) => okJson<{ sql: string }>(r, 'compile sql'))
    .then((x) => x.sql);
}
export async function listDashboards(): Promise<Dashboard[]> {
  return authFetch('/api/dashboards').then((r) => okJson<Dashboard[]>(r, 'list dashboards'));
}
export async function createDashboard(d: Dashboard): Promise<Dashboard> {
  return authFetch('/api/dashboards', json(d)).then((r) => okJson<Dashboard>(r, 'create dashboard'));
}
export async function saveDashboard(d: Dashboard): Promise<Dashboard> {
  return authFetch(`/api/dashboards/${d.id}`, { ...json(d), method: 'PUT' }).then((r) => okJson<Dashboard>(r, 'save dashboard'));
}
export async function deleteDashboard(id: string): Promise<void> {
  const r = await authFetch(`/api/dashboards/${id}`, { method: 'DELETE' }); if (!r.ok) throw new Error(`delete failed: ${r.status}`);
}

export interface ColumnPolicyColumn { name: string; hidden: boolean; pii: boolean }
export interface ColumnPolicyTable { table: string; label: string; columns: ColumnPolicyColumn[] }

export async function getColumnPolicy(): Promise<ColumnPolicyTable[]> {
  return authFetch('/api/dashboards/column-policy')
    .then((r) => okJson<{ tables: ColumnPolicyTable[] }>(r, 'load column policy'))
    .then((b) => b.tables);
}

export async function saveColumnPolicy(payload: Record<string, string[]>): Promise<void> {
  const r = await authFetch('/api/dashboards/column-policy', { ...json(payload), method: 'PUT' });
  if (!r.ok) throw new Error(`save column policy failed: ${r.status}`);
}

export interface AuthCapabilities { identityAdmin: boolean; syncClientAdmin: boolean; passwordResetEmail?: boolean }
export interface OidcConfig { scopes?: string; resource?: string | null; mode?: 'keycloak' | 'oidc'; issuerUrl: string; clientId: string; audience: string | null }
/** Which sign-in the server runs. An older server sends no `auth` block; read that as not local. */
export interface AuthModeConfig { mode: 'keycloak' | 'oidc' | 'local'; setupRequired: boolean }
/** `oidc` is null under local sign-in and under the dev bypass. */
export interface ClientConfig { authCapabilities?: AuthCapabilities; auth?: AuthModeConfig; dashboardSqlEnabled: boolean; authEnforced: boolean; version: string; environment: string; oidc: OidcConfig | null }
export async function fetchClientConfig(): Promise<ClientConfig> {
  const r = await authFetch('/api/config');
  if (!r.ok) return { dashboardSqlEnabled: false, authEnforced: false, version: '', environment: '', oidc: null };
  return r.json();
}

export interface FeatureFlag { id: string; labelKey: string; descriptionKey: string; value: boolean }

export const fetchFeatureFlags = (): Promise<FeatureFlag[]> =>
  authFetch('/api/settings/flags').then((r) => okJson<FeatureFlag[]>(r, 'list feature flags'));

export const setFeatureFlag = (key: string, value: boolean): Promise<{ key: string; value: boolean }> =>
  authFetch(`/api/settings/flags/${encodeURIComponent(key)}`, jbody({ value }, 'PUT'))
    .then((r) => okJson<{ key: string; value: boolean }>(r, 'set feature flag'));

/** The issuing lab's letterhead identity, keyed by its `lab.*` app_settings keys. */
export type LabIdentity = Record<string, string>;

export interface LabIdentityField {
  id: string;
  labelKey: string;
  multiline: boolean;
  /** Present when the field must be PICKED from a list rather than typed: `facility-registers`, or
   *  `country` (the codes of `valueSetUrl`). See `LAB_IDENTITY_FIELDS` (@openldr/config) for why
   *  free text is unsafe for a register URI. */
  source?: 'facility-registers' | 'country';
  /** For `source: 'country'`: the value set the picker lists. */
  valueSetUrl?: string;
}
/** Field definitions come FROM the server: `@openldr/config` re-exports an env loader that reads
 *  process.env, so studio cannot import the registry (same reason feature flags work this way). */
export interface LabIdentityResponse {
  fields: LabIdentityField[];
  values: LabIdentity;
  logo: { maxBytes: number; mimeTypes: string[] };
}

export const fetchLabIdentity = (): Promise<LabIdentityResponse> =>
  authFetch('/api/settings/lab').then((r) => okJson<LabIdentityResponse>(r, 'load lab identity'));

/** ⛔ The PUT answers with the values map ITSELF, where the GET above wraps it as
 *  `{ fields, values, logo }`. That asymmetry is deliberate on the server (`return after`,
 *  apps/server/src/settings-routes.ts) and pinned by its own route test: a save has no need to
 *  re-send the field list or the logo limits, which never change.
 *
 *  ⚠ This used to be declared as `{ values: LabIdentity }`. Nothing caught the lie, because
 *  `okJson<T>` casts rather than validates, so it type-checked perfectly and then handed the
 *  Laboratory page `undefined` for its values on every successful save. The page threw
 *  "Cannot read properties of undefined (reading 'lab.logo')" into the error boundary over a write
 *  that had already landed. Reported 2026-08-21. */
export const saveLabIdentity = (patch: LabIdentity): Promise<LabIdentity> =>
  authFetch('/api/settings/lab', jbody(patch, 'PUT')).then((r) => okJson<LabIdentity>(r, 'save lab identity'));

export interface NumberSetting {
  id: string;
  labelKey: string;
  descriptionKey: string;
  value: number;
  min: number;
  max: number;
}

export const fetchNumberSettings = (): Promise<NumberSetting[]> =>
  authFetch('/api/settings/numbers').then((r) => okJson<NumberSetting[]>(r, 'list number settings'));

export const setNumberSetting = (key: string, value: number): Promise<{ key: string; value: number }> =>
  authFetch(`/api/settings/numbers/${encodeURIComponent(key)}`, jbody({ value }, 'PUT'))
    .then((r) => okJson<{ key: string; value: number }>(r, 'set number setting'));

// ── Lab ⇄ central sync (S4) ────────────────────────────────────────────────────
// Studio MIRRORS the server shapes: SyncConfigView/SyncConfigInput (@openldr/config)
// + SyncStatus/SyncDirectionStatus (@openldr/bootstrap sync-handle).
export type SyncMode = 'push' | 'pull' | 'bidirectional';
/** GET /api/settings/sync — never carries the secret value, only `clientSecretSet`. */
export interface SyncConfigView {
  enabled: boolean;
  mode: SyncMode;
  centralUrl: string;
  siteId: string;
  oidcIssuer: string;
  clientId: string;
  clientSecretSet: boolean;
  intervalMinutes: number;
  /** Keep a live link to central (central management slice 6). */
  liveLink: boolean;
  /** Whether a lab signing private key is stored (S5). Write-only: the value is never returned. */
  signingKeySet: boolean;
  /** Central's public key (DER hex), readable — a public key is not a secret (S5). */
  centralPublicKey: string;
}
/** PUT /api/settings/sync — `clientSecret` is WRITE-ONLY: omit it to preserve the stored value.
 *  `centralPublicKey` is OPTIONAL: omit it to preserve the enrollment-pinned key. */
export interface SyncConfigInput {
  enabled: boolean;
  mode: SyncMode;
  centralUrl: string;
  siteId: string;
  oidcIssuer: string;
  clientId: string;
  clientSecret?: string;
  intervalMinutes: number;
  /** Optional: omit it to keep the stored value. */
  liveLink?: boolean;
  centralPublicKey?: string;
}
export interface SyncDirectionStatus {
  running: boolean;
  lastSeq: number;
  lastSyncedAt: string | null;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastError: string | null;
}
export interface SyncStatus {
  enabled: boolean;
  mode: SyncMode;
  centralUrl: string;
  siteId: string;
  push: SyncDirectionStatus | null;
  pull: SyncDirectionStatus | null;
  pendingPush: number;
}

export const fetchSyncConfig = (): Promise<SyncConfigView> =>
  authFetch('/api/settings/sync').then((r) => okJson<SyncConfigView>(r, 'load sync config'));

/** A save's answer: the view, plus how many earlier records got the site id, or that it failed. */
export type SyncConfigSaved = SyncConfigView & { stampedEarlierRecords?: number; stampFailed?: true };
export const saveSyncConfig = (cfg: SyncConfigInput): Promise<SyncConfigSaved> =>
  authFetch('/api/settings/sync', jbody(cfg, 'PUT')).then((r) => okJson<SyncConfigView>(r, 'save sync config'));

export const fetchSyncStatus = (): Promise<SyncStatus> =>
  authFetch('/api/settings/sync/status').then((r) => okJson<SyncStatus>(r, 'sync status'));

export interface SyncActivityRow {
  id: string;
  occurredAt: string;
  direction: 'push' | 'pull' | 'amend';
  event: 'synced' | 'failed' | 'quarantined' | 'diverged';
  records: number;
  error: string | null;
  metadata: Record<string, unknown> | null;
}

export const fetchSyncActivity = (): Promise<SyncActivityRow[]> =>
  authFetch('/api/settings/sync/activity').then((r) => okJson<SyncActivityRow[]>(r, 'sync activity'));

/** POST /api/settings/sync/now. Returns 409 `{triggered:false,reason:'disabled'}` when sync is off —
 *  surface that as a result rather than an error so the caller can show an info toast. */
export async function triggerSyncNow(): Promise<{ triggered: boolean; reason?: string }> {
  const r = await authFetch('/api/settings/sync/now', jbody({}, 'POST'));
  if (r.status === 409) return r.json() as Promise<{ triggered: boolean; reason?: string }>;
  return okJson<{ triggered: boolean; reason?: string }>(r, 'sync now');
}

// ── Central enrollment (sync S4d) ──────────────────────────────────────────────
// Studio MIRRORS the server shapes: EnrollResult (@openldr/bootstrap enrollment) +
// SyncSiteRow (@openldr/db sync-site-store). The clientSecret is returned ONLY by
// enroll/rotate and is NEVER re-fetchable — GET /sites carries no secret.
export interface SyncSiteRow {
  siteId: string;
  name: string | null;
  clientId: string;
  enrolledAt: string;
  enrolledBy: string | null;
  status: 'active' | 'revoked';
}
export interface EnrollResult {
  clientId: string;
  clientSecret: string;
  siteId: string;
  centralUrl: string;
  oidcIssuer: string;
}

/** Build an Error that carries the HTTP status so the caller can map 400/404/409/503 to a
 *  precise toast instead of the raw server message. */
async function statusError(res: Response, what: string): Promise<Error & { status: number }> {
  return Object.assign(new Error(formatApiError(what, await errorDetail(res))), { status: res.status });
}

export const fetchSites = (): Promise<SyncSiteRow[]> =>
  authFetch('/api/settings/sync/sites').then((r) => okJson<SyncSiteRow[]>(r, 'list sites'));

// ── Central management slice 1: site reports ──────────────────────────────────
// Studio MIRRORS the server shapes: SiteReport (@openldr/sync site-report) and SiteHealthRow
// (@openldr/bootstrap site-health). Both routes need central.manage.
export interface SiteReportDirection { lastSuccessAt: string | null; lastErrorAt: string | null; lastError: string | null; lastOkAt: string | null }
export interface SiteReportBundle { id: string; version: string; type: 'plugin' | 'content-pack' | 'form-template'; status: string }
export interface SiteReport {
  reportedAt: string;
  version: string;
  installKind: 'desktop' | 'launcher' | 'server';
  intervalMinutes: number;
  bundles: SiteReportBundle[];
  sync: {
    mode: 'push' | 'pull' | 'bidirectional';
    push: SiteReportDirection | null;
    pull: SiteReportDirection | null;
    pendingPush: number;
    oldestPendingAt: string | null;
    quarantined: number;
    divergences: number;
  };
  diskFreeBytes: number | null;
}
export type SiteHealth = 'ok' | 'warning' | 'not-heard-from' | 'never';
export interface SiteHealthRow {
  siteId: string;
  name: string | null;
  status: string;
  health: SiteHealth;
  /** When central received the latest report (central's clock), or null. */
  receivedAt: string | null;
  report: SiteReport | null;
  /** Each direction's outcome, worked out by central with the same rule as health. Null with no report. */
  directions: { push: DirectionOutcome | null; pull: DirectionOutcome | null } | null;
}
export interface DirectionOutcome { failed: boolean; workedAt: string | null }

export const fetchSiteHealth = (): Promise<SiteHealthRow[]> =>
  authFetch('/api/settings/sync/site-health').then((r) => okJson<SiteHealthRow[]>(r, 'list site health'));

export async function fetchSiteHealthOne(siteId: string): Promise<SiteHealthRow> {
  const res = await authFetch(`/api/settings/sync/site-health/${encodeURIComponent(siteId)}`);
  if (!res.ok) throw await statusError(res, 'load site report');
  return res.json() as Promise<SiteHealthRow>;
}

// ── Central management slice 2: a site's plan, kept at central ──────────────────
// Studio MIRRORS SitePlan and PlanResult (@openldr/sync site-plan) and SitePlanView
// (@openldr/bootstrap site-plans). All three routes need central.manage.
export interface SitePlanBundle { id: string; version: string }
export interface SitePlanSettings { syncIntervalMinutes?: number; updateCheckEnabled?: boolean }
export interface SitePlan { plugins: SitePlanBundle[]; packs: SitePlanBundle[]; settings: SitePlanSettings; openldrVersion?: string }
export interface PlanStepResult { kind: 'plugin' | 'pack' | 'setting' | 'plan' | 'openldr'; id: string; to: string; ok: boolean; error: string | null }
export interface PlanResult { revision: number; outcome: 'applied' | 'declined' | 'failed'; by: string; at: string; steps: PlanStepResult[] }
export interface SitePlanView {
  siteId: string;
  revision: number | null;
  plan: SitePlan | null;
  savedAt: string | null;
  savedBy: string | null;
  result: PlanResult | null;
}

const planPath = (siteId: string): string => `/api/settings/sync/sites/${encodeURIComponent(siteId)}/plan`;

export async function fetchSitePlan(siteId: string): Promise<SitePlanView> {
  const res = await authFetch(planPath(siteId));
  if (!res.ok) throw await statusError(res, 'load the plan');
  return res.json() as Promise<SitePlanView>;
}

export async function saveSitePlan(siteId: string, plan: SitePlan): Promise<SitePlanView> {
  const res = await authFetch(planPath(siteId), jbody(plan, 'PUT'));
  if (!res.ok) throw await statusError(res, 'save the plan');
  return res.json() as Promise<SitePlanView>;
}

/** Copies fromSiteId's plan to siteId as siteId's next revision. */
export async function copySitePlan(siteId: string, fromSiteId: string): Promise<SitePlanView> {
  const res = await authFetch(`${planPath(siteId)}/copy-from/${encodeURIComponent(fromSiteId)}`, { method: 'POST' });
  if (!res.ok) throw await statusError(res, 'copy the plan');
  return res.json() as Promise<SitePlanView>;
}

// ── Central management slice 3: user jobs for a site, kept at central ──────────
// Studio MIRRORS SiteJob and JobResult (@openldr/sync site-job) and SiteJobView
// (@openldr/bootstrap site-jobs). All three routes need central.manage.
export type SiteJobKind = 'add_user' | 'disable_user' | 'reset_password';
export interface JobResult {
  jobId: string;
  outcome: 'done' | 'declined' | 'failed';
  by: string;
  at: string;
  error: string | null;
  temporaryPassword: null;
  note: string | null;
}
export interface SiteJobView {
  id: string;
  kind: SiteJobKind;
  username: string;
  role: string | null;
  name: string | null;
  email: string | null;
  requestedBy: string;
  requestedAt: string;
  state: 'waiting' | 'done' | 'declined' | 'failed';
  result: JobResult | null;
  passwordWaiting: boolean;
  passwordFor: string | null;
  passwordIsMine: boolean;
}
export interface SiteJobInput { kind: SiteJobKind; username: string; role?: string; name?: string | null; email?: string | null }

const jobsPath = (siteId: string): string => `/api/settings/sync/sites/${encodeURIComponent(siteId)}/jobs`;

export async function fetchSiteJobs(siteId: string, page: number, pageSize: number): Promise<{ rows: SiteJobView[]; total: number }> {
  const res = await authFetch(`${jobsPath(siteId)}?page=${page}&pageSize=${pageSize}`);
  if (!res.ok) throw await statusError(res, "load the site's user requests");
  return res.json() as Promise<{ rows: SiteJobView[]; total: number }>;
}

export async function addSiteJob(siteId: string, body: SiteJobInput): Promise<{ id: string }> {
  const res = await authFetch(jobsPath(siteId), jbody(body, 'POST'));
  if (!res.ok) throw await statusError(res, 'send the request');
  return res.json() as Promise<{ id: string }>;
}

/** The temporary password a site sent back, once, to the user who asked. */
export async function revealSiteJobPassword(siteId: string, jobId: string): Promise<string> {
  const res = await authFetch(`${jobsPath(siteId)}/${encodeURIComponent(jobId)}/password`, { method: 'POST' });
  if (!res.ok) throw await statusError(res, 'show the password');
  return ((await res.json()) as { temporaryPassword: string }).temporaryPassword;
}

// ── Central management slice 2: central's changes, at the site ──────────────────
// Studio MIRRORS PlanStep (@openldr/bootstrap plan-difference) and the /api/central-changes body.
// All three routes need central.approve.
export interface CentralChangeStep {
  /** Slice 4: 'openldr' is an update of OpenLDR itself. */
  kind: 'plugin' | 'pack' | 'setting' | 'openldr';
  id: string;
  from: string | null;
  to: string;
  /** Slice 4, openldr only: the update runs first and the rest after the restart. */
  first?: boolean;
  capabilities?: string[];
  problem: string | null;
}
export type CentralChangesState = 'waiting' | 'applying' | 'updating' | 'applied' | 'declined' | 'failed';
/** Slice 4: what an approval answers when it starts an OpenLDR update. */
export interface UpdateStarted { revision: number; outcome: 'updating'; version: string; at: string }
/** Slice 3: a user job this site received. `job` is null when the site cannot read it. */
export interface CentralJobRow {
  id: string;
  job: { id: string; kind: SiteJobKind; username: string; role: string | null; name: string | null; email: string | null; requestedBy: string; requestedAt: string } | null;
  receivedAt: string;
  state: 'waiting' | 'running' | 'done' | 'declined' | 'failed';
  result: JobResult | null;
}
export interface CentralChangesView {
  /** Slice 3: the user jobs this site received. */
  jobs?: CentralJobRow[];
  revision: number | null;
  receivedAt?: string;
  state?: CentralChangesState;
  /** Slice 4: while the state is updating, the version OpenLDR updates to. */
  updatingTo?: string;
  steps?: CentralChangeStep[];
  result?: PlanResult | null;
}

export async function fetchCentralChanges(): Promise<CentralChangesView> {
  const res = await authFetch('/api/central-changes');
  if (!res.ok) throw await statusError(res, "load central's changes");
  return res.json() as Promise<CentralChangesView>;
}

/** A 409 carries why: a newer revision arrived ('stale'), or an apply is running ('busy'). */
async function centralChangesError(res: Response, what: string): Promise<Error> {
  if (res.status === 409) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    return Object.assign(new Error(body.error ?? 'stale'), { status: 409, conflict: body.error === 'busy' ? 'busy' : 'stale' });
  }
  return statusError(res, what);
}

/** reviewed: for each plugin, the permissions the approver was shown. */
export async function approveCentralChanges(revision: number, reviewed: Record<string, string[]>): Promise<PlanResult | UpdateStarted> {
  const res = await authFetch(`/api/central-changes/${revision}/approve`, jbody({ reviewed }, 'POST'));
  if (!res.ok) throw await centralChangesError(res, "approve central's changes");
  return res.json() as Promise<PlanResult | UpdateStarted>;
}

/** Slice 3: runs one user job. The answer is the only place the site shows the new password. */
export async function approveCentralJob(jobId: string): Promise<{ result: JobResult; temporaryPassword: string | null }> {
  const res = await authFetch(`/api/central-changes/jobs/${encodeURIComponent(jobId)}/approve`, { method: 'POST' });
  if (!res.ok) throw await centralChangesError(res, 'approve the request');
  return res.json() as Promise<{ result: JobResult; temporaryPassword: string | null }>;
}

export async function declineCentralJob(jobId: string): Promise<JobResult> {
  const res = await authFetch(`/api/central-changes/jobs/${encodeURIComponent(jobId)}/decline`, { method: 'POST' });
  if (!res.ok) throw await centralChangesError(res, 'decline the request');
  return res.json() as Promise<JobResult>;
}

export async function declineCentralChanges(revision: number): Promise<PlanResult> {
  const res = await authFetch(`/api/central-changes/${revision}/decline`, { method: 'POST' });
  if (!res.ok) throw await centralChangesError(res, "decline central's changes");
  return res.json() as Promise<PlanResult>;
}

export async function enrollSite(body: { siteId: string; name?: string; centralUrl: string }): Promise<EnrollResult> {
  const res = await authFetch('/api/settings/sync/enroll', jbody(body, 'POST'));
  if (!res.ok) throw await statusError(res, 'enroll site');
  return res.json() as Promise<EnrollResult>;
}

export async function rotateSite(siteId: string): Promise<{ clientId: string; clientSecret: string }> {
  const res = await authFetch(`/api/settings/sync/sites/${encodeURIComponent(siteId)}/rotate`, jbody({}, 'POST'));
  if (!res.ok) throw await statusError(res, 'rotate site');
  return res.json() as Promise<{ clientId: string; clientSecret: string }>;
}

export async function revokeSite(siteId: string): Promise<{ revoked: boolean }> {
  const res = await authFetch(`/api/settings/sync/sites/${encodeURIComponent(siteId)}/revoke`, jbody({}, 'POST'));
  if (!res.ok) throw await statusError(res, 'revoke site');
  return res.json() as Promise<{ revoked: boolean }>;
}

export async function downloadCentralCertificate(): Promise<void> {
  const res = await authFetch('/api/settings/sync/central-certificate');
  if (!res.ok) throw Object.assign(new Error('cert download failed'), { status: res.status });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'central-certificate.pem';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export type DangerAction = 'reset-dashboards' | 'factory-reset' | 'clear-audit';

export const runDangerAction = (action: DangerAction): Promise<{ ok: boolean; action: string }> =>
  authFetch(`/api/settings/danger/${action}`, jbody({}, 'POST'))
    .then((r) => okJson<{ ok: boolean; action: string }>(r, `danger:${action}`));

// ── FHIR validation strictness (Danger Zone) ───────────────────────────────────
export type ValidationStrictness = 'low' | 'medium' | 'high';

export const getValidation = (): Promise<{ strictness: ValidationStrictness }> =>
  authFetch('/api/settings/validation').then((r) => okJson<{ strictness: ValidationStrictness }>(r, 'get validation strictness'));

export const setValidation = (strictness: ValidationStrictness): Promise<{ strictness: ValidationStrictness }> =>
  authFetch('/api/settings/validation', jbody({ strictness }, 'PUT'))
    .then((r) => okJson<{ strictness: ValidationStrictness }>(r, 'set validation strictness'));

export interface HealthCheckResult { status: string; latencyMs: number; detail?: string }
export interface HealthReport { status: string; checks: Record<string, HealthCheckResult> }

// Audit
export interface AuditEvent {
  id: string;
  occurredAt: string;
  actorType: 'user' | 'system' | 'cli';
  actorId: string | null;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  metadata?: Record<string, unknown>;
}
export interface AuditQuery {
  action?: string;
  entityType?: string;
  entityId?: string;
  actorId?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
  filters?: ParsedFilter[];
  sorts?: ParsedSort[];
}
export const queryAudit = (q: AuditQuery): Promise<{ events: AuditEvent[]; total: number }> => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v == null || v === '') continue;
    p.set(k, k === 'filters' || k === 'sorts' ? JSON.stringify(v) : String(v));
  }
  return apiGet(`/api/audit?${p.toString()}`, 'query audit');
};
export const getAuditEvent = (id: string): Promise<AuditEvent> => apiGet(`/api/audit/${id}`, 'get audit event');

// Users
export interface User {
  id: string;
  subject: string | null;
  username: string;
  displayName: string | null;
  email: string | null;
  roles: string[];
  status: 'active' | 'disabled';
  lastLoginAt: string | null;
  createdAt: string | null;
}
export interface CreateUserInput {
  username: string;
  displayName?: string | null;
  email?: string | null;
  roles?: string[];
}
export const USER_ROLES = ['lab_admin', 'lab_manager', 'lab_technician', 'data_analyst', 'system_auditor'] as const;

/** SP6 composed model: Keycloak identity + local profile extras. */
export interface UserSummary {
  id: string;
  subject?: string;
  username: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  enabled: boolean;
  roles: string[];
  createdAt: string | null;
  extras: Record<string, string>;
  formSchemaId: string | null;
  formVersion: number | null;
}

export type CreateUserPayload = {
  username: string;
  email?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  roles?: string[];
  password?: string;
  extras?: Record<string, { value: string; fhirPath: string | null }>;
  formSchemaId?: string | null;
  formVersion?: number | null;
};

export const listUsers = (): Promise<UserSummary[]> => apiGet('/api/users', 'list users');
export interface UserDirectoryPage { rows: UserSummary[]; offset: number; limit: number; total: null; hasMore: boolean }
export const listUserDirectory = (options: { offset?: number; limit?: number; search?: string; enabled?: boolean } = {}): Promise<UserDirectoryPage> => {
  const query = new URLSearchParams({ offset: String(options.offset ?? 0), limit: String(options.limit ?? 25) });
  if (options.search) query.set('search', options.search);
  if (options.enabled !== undefined) query.set('enabled', String(options.enabled));
  return apiGet(`/api/users?${query}`, 'list user directory');
};

/** The password rules local sign-in checks when an admin sets a password. */
export type PasswordRule = 'too_short' | 'too_long' | 'same_as_username';
const PASSWORD_RULES = new Set<string>(['too_short', 'too_long', 'same_as_username']);

/** createUser and resetUserPassword throw this when the server answers 400 with a password rule. */
export class PasswordRuleError extends Error {
  constructor(readonly rule: PasswordRule, what: string) {
    super(`${what} failed: ${rule}`);
    this.name = 'PasswordRuleError';
  }
}

/** Throws PasswordRuleError for a 400 that names a password rule. Reads a copy, so the body stays readable. */
async function throwIfPasswordRule(res: Response, what: string): Promise<void> {
  if (res.status !== 400) return;
  const body = await res.clone().json().catch(() => null) as { error?: unknown } | null;
  const rule = body?.error;
  if (typeof rule === 'string' && PASSWORD_RULES.has(rule)) throw new PasswordRuleError(rule as PasswordRule, what);
}

export const createUser = (i: CreateUserPayload): Promise<UserSummary> =>
  authFetch('/api/users', jbody(i, 'POST')).then(async (r) => {
    await throwIfPasswordRule(r, 'create user');
    return okJson<UserSummary>(r, 'create user');
  });
export const updateUser = (id: string, i: Partial<CreateUserPayload>): Promise<UserSummary> =>
  authFetch(`/api/users/${id}`, jbody(i, 'PUT')).then((r) => okJson<UserSummary>(r, 'update user'));
export const setUserStatus = (id: string, enabled: boolean): Promise<UserSummary> =>
  authFetch(`/api/users/${id}/status`, jbody({ enabled }, 'POST')).then((r) => okJson<UserSummary>(r, 'set user status'));
export const listPublishedForms = (targetPage: string): Promise<FormSummary[]> =>
  apiGet(`/api/forms/published?targetPage=${encodeURIComponent(targetPage)}`, 'list published forms');

export interface CurrentUser {
  id: string;
  username: string;
  displayName: string | null;
  roles: string[];
}
export const getMe = (): Promise<CurrentUser> =>
  authFetch('/api/me').then((res) => okJson<CurrentUser>(res, 'get current user'));

/** The signed-in user's own studio preferences. Stored on the server so they follow the login.
 *  Mirrors UserPreferences in packages/bootstrap/src/user-preferences.ts. */
export interface UserPreferences { theme?: 'light' | 'dark'; sidebarCollapsed?: boolean; startPage?: string; language?: 'en' | 'fr' | 'pt'; /** A layout id, or 'full' for the full sidebar. Absent: the role default. */ layout?: string }
/** A missing key is left alone; null clears it. */
export type UserPreferencesPatch = { [K in keyof UserPreferences]?: UserPreferences[K] | null };
export const getMyPreferences = (): Promise<UserPreferences> =>
  authFetch('/api/me/preferences').then((res) => okJson<UserPreferences>(res, 'read preferences'));
export const saveMyPreferences = (patch: UserPreferencesPatch): Promise<UserPreferences> =>
  authFetch('/api/me/preferences', jbody(patch, 'PUT')).then((res) => okJson<UserPreferences>(res, 'save preferences'));
export const resetUserPassword = (id: string, password: string, temporary: boolean): Promise<void> =>
  authFetch(`/api/users/${id}/reset-password`, jbody({ password, temporary }, 'POST')).then(async (r) => {
    await throwIfPasswordRule(r, 'reset password');
    if (!r.ok) throw new Error(`reset password failed: ${r.status}`);
  });
export const sendUserResetEmail = (id: string): Promise<void> =>
  authFetch(`/api/users/${id}/send-reset-email`, { method: 'POST' }).then((r) => { if (!r.ok) throw new Error(`send reset email failed: ${r.status}`); });
export const forceUserLogout = (id: string): Promise<void> =>
  authFetch(`/api/users/${id}/force-logout`, { method: 'POST' }).then((r) => { if (!r.ok) throw new Error(`force logout failed: ${r.status}`); });

// ── Access keys (apps/server/src/access-key-routes.ts) ─────────────────────────
/** Mirrors AccessKeyRecord (packages/db/src/access-key-store.ts). It never holds the key. */
export interface AccessKey {
  id: string; userId: string; name: string; prefix: string;
  createdBy: string | null; createdAt: string;
  expiresAt: string | null; revokedAt: string | null; lastUsedAt: string | null;
}
/** Revoked and expired keys are in the list too. */
export const listAccessKeys = (userId: string): Promise<AccessKey[]> =>
  apiGet<{ keys: AccessKey[] }>(`/api/users/${encodeURIComponent(userId)}/keys`, 'list access keys').then((r) => r.keys);
/** The only answer that ever holds a key. The caller shows it once and keeps it nowhere else.
 *  `expiresAt` is a full ISO date-time, or null for no expiry. */
export const createAccessKey = (userId: string, input: { name: string; expiresAt: string | null }): Promise<{ key: string; record: AccessKey }> =>
  authFetch(`/api/users/${encodeURIComponent(userId)}/keys`, jbody(input, 'POST'))
    .then((r) => okJson<{ key: string; record: AccessKey }>(r, 'create access key'));
export const revokeAccessKey = (userId: string, keyId: string): Promise<void> =>
  apiDelete(`/api/users/${encodeURIComponent(userId)}/keys/${encodeURIComponent(keyId)}`, 'revoke access key');

// ── Facility registry (hand entry via the Users pattern) ──────────────────────
// Mirrors the server's FacilityRecord (packages/db/src/facility-registry-store.ts) as returned
// verbatim by GET/POST/PUT /api/facilities.
export interface Facility {
  id: string;
  /** The register this facility is listed in, by canonical URI. With `facilityCode`, its identity. */
  facilitySystem: string | null;
  /** The code that register carries for it. */
  facilityCode: string | null;
  /** @deprecated Superseded by `facilityCode` (migration 086); still served through the transition. */
  localCode: string | null;
  /** @deprecated Superseded by `facilitySystem`. */
  nationalSystem: string | null;
  /** @deprecated Superseded by `facilityCode`. */
  nationalCode: string | null;
  name: string;
  level: string | null;
  ownership: string | null;
  status: string | null;
  country: string | null;
  zone: string | null;
  region: string | null;
  district: string | null;
  council: string | null;
  ward: string | null;
  village: string | null;
  addressText: string | null;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
  /** Fields the Facility form added beyond the core columns above. */
  extras: Record<string, unknown>;
  /** NULL = lab-local, 'central' = central-managed and replaceable by down-sync. */
  managedOrigin: string | null;
  source: 'manual' | 'import';
  /** Task 10: registry MEMBERSHIP — `in_register` / `dropped` / `not_registered` (migration 081's
   *  `FACILITY_REGISTER_STATE_*` constants) — distinct from `status` above, which is operational
   *  only. Always present on a real response (the column is `NOT NULL DEFAULT 'not_registered'`
   *  and `toRecord()` — packages/db/src/facility-registry-store.ts — reads it back on every row),
   *  unlike `health`/`mappingCount` below, which genuinely are list()-only. */
  registerState: string;
  /** Task 4 (scale): mapping/projection health, derived per row — see `FacilityHealth`
   *  (`@openldr/db`, aliased above as `FacilityRowHealth`) and `FacilityListRow.health`
   *  (facility-registry-store.ts). Optional, not just theoretically: `list()` computes it via a
   *  join, but `get`/`create`/`update` (facility-registry-store.ts's `get`/`upsert`) resolve a
   *  plain `FacilityRecord`, which carries neither field — so a `Facility` this app just created or
   *  edited (see `Facilities.tsx`'s `upsert()`) genuinely does not have one until the next list page
   *  reload. Required fields here would be a promise this type cannot keep for every caller. */
  health?: FacilityRowHealth;
  /** How many active mappings currently resolve to this facility. Same list()-only availability as
   *  `health` above, and for the same reason. */
  mappingCount?: number;
}

export interface FacilitySubmit {
  answers: Record<string, unknown>;
  /** The form-DEFINITION id (not the schema's own slug) — the server resolves this via
   *  ctx.forms.get() to read the field list back out and decide which answers are core columns. */
  formSchemaId: string | null;
  formVersion: number | null;
}

// Task 4 (scale): GET /api/facilities is now a real paged endpoint (Task 3) — `list()`
// (facility-registry-store.ts) returns an EXACT `total` alongside one page of rows, so the client
// requests a bounded page instead of a client-side cap on how many rows to fetch at once (the
// previous `FACILITIES_LIST_LIMIT = 2000` approach this replaced, and the `truncated` banner that
// went with it — see Facilities.tsx's PAGE_SIZE for why paging, not virtualization, is what makes a
// 10-15k-row register usable here).
export interface FacilityListQuery {
  q?: string;
  country?: string; zone?: string; region?: string; district?: string; council?: string;
  status?: string; level?: string; ownership?: string;
  nationalSystem?: string; source?: string; managedOrigin?: string;
  /** Task 10: registry membership — `in_register` / `dropped` / `not_registered`. */
  registerState?: string;
  health?: FacilityRowHealth;
  limit?: number; offset?: number;
  /** Task 5: the shared table-query grammar (`@openldr/table-query`), validated server-side
   *  against `FACILITY_COLUMNS`. ANDed with the named params above, never a replacement for them —
   *  `q`, `health` and `nationalSystem` have no grammar column and still travel by name. */
  filters?: ParsedFilter[];
  sorts?: ParsedSort[];
}
/** Mirrors the route's own return shape (facilities-routes.ts's `GET /api/facilities`): `limit`
 *  echoes the store's own default (`DEFAULT_LIST_LIMIT`) when the caller sent none, never the
 *  possibly-shorter `rows.length` — see that route's comment on why. `number`, not `number | null`
 *  (M4, whole-branch review): the route always returns `limit: limit ?? DEFAULT_LIST_LIMIT`, which
 *  is never null — a `number | null` type here claimed a possibility the wire shape doesn't have. */
export interface FacilityPage { rows: Facility[]; total: number; limit: number; offset: number }

export const listFacilities = (query: FacilityListQuery = {}): Promise<FacilityPage> => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue;
    if (k === 'filters' || k === 'sorts') {
      // JSON, not `String(v)` — an array of rule objects stringifies to "[object Object]"
      // otherwise. An EMPTY array is skipped rather than sent as "[]": the route parses "[]"
      // fine, but it would put noise in every request and every shareable link.
      if (!Array.isArray(v) || v.length === 0) continue;
      p.set(k, JSON.stringify(v));
      continue;
    }
    p.set(k, String(v));
  }
  const qs = p.toString();
  return apiGet(`/api/facilities${qs ? `?${qs}` : ''}`, 'list facilities');
};
export const createFacility = (body: FacilitySubmit): Promise<Facility> =>
  authFetch('/api/facilities', jbody(body, 'POST')).then((r) => okJson<Facility>(r, 'create facility'));
export const updateFacility = (id: string, body: FacilitySubmit): Promise<Facility> =>
  authFetch(`/api/facilities/${encodeURIComponent(id)}`, jbody(body, 'PUT')).then((r) => okJson<Facility>(r, 'update facility'));
// Scoped fix (Minor 1): the shared `apiDelete` helper collapses every failure to a bare
// "<what> failed: <status>", discarding the server's own JSON message. That helper is used by
// many other pages' delete calls, which are left untouched — only this one call is rewired to
// extract the response body (via the same errorDetail/formatApiError okJson already uses) so a
// 403 ("insufficient capability") or 404 from facilities-routes.ts reaches the operator verbatim
// instead of as "delete facility failed: 403".
export async function deleteFacility(id: string): Promise<void> {
  const res = await authFetch(`/api/facilities/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (res.ok || res.status === 204) return;
  throw new Error(formatApiError('delete facility', await errorDetail(res)));
}

/** What a bulk delete is scoped to: the SAME selection `listFacilities` sends, minus paging and
 *  sorting, which cannot change which rows match.
 *
 *  ⚠ `health` is deliberately absent. The registry list accepts it, but it is a join predicate with
 *  no column in the shared grammar, so the delete cannot honour it — and the route REFUSES a
 *  selection carrying it rather than silently widening to the whole register. Keeping it off this
 *  type is what stops a caller sending it by habit. */
export interface FacilityBulkSelection {
  q?: string;
  country?: string;
  zone?: string;
  region?: string;
  district?: string;
  council?: string;
  status?: string;
  level?: string;
  ownership?: string;
  nationalSystem?: string;
  source?: string;
  managedOrigin?: string;
  registerState?: string;
  /** The shared grammar, serialised exactly as `listFacilities` serialises it. */
  filters?: string;
}

export interface FacilityBulkDeletePreview {
  /** Every facility the selection matches — not a page. This is the number the operator confirms. */
  total: number;
  /** How many the reporting dimension (`facility_map`) currently points at, or NULL when the
   *  warehouse could not be reached. Render null as unknown, NEVER as 0: "none are in use" is the
   *  most reassuring possible lie to tell someone about to delete a register. */
  inUse: number | null;
  /** A handful of the matched rows, by name. The count guard cannot detect a filter that is parsed
   *  wrongly but consistently at both ends; a recognisable name can. */
  sample: { id: string; name: string; facilityCode: string | null }[];
}

/** What the selection matches right now, for the confirm dialog. Reads nothing and writes nothing. */
export async function previewBulkDeleteFacilities(
  selection: FacilityBulkSelection,
): Promise<FacilityBulkDeletePreview> {
  const res = await authFetch('/api/facilities/bulk-delete/preview', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ selection }),
  });
  if (!res.ok) throw new Error(formatApiError('preview bulk delete', await errorDetail(res)));
  return res.json() as Promise<FacilityBulkDeletePreview>;
}

/** Delete everything the selection matches.
 *
 *  ⛔ `expectedCount` is the count the operator actually confirmed, and the server refuses with 409
 *  unless the selection STILL matches exactly that many. Pass the number that was on screen, never
 *  a freshly-fetched one — re-reading it here would defeat the entire guard by confirming whatever
 *  the set happens to be at the moment of the click. */
export async function bulkDeleteFacilities(
  selection: FacilityBulkSelection,
  expectedCount: number,
): Promise<{ deleted: number; inUse: number | null }> {
  const res = await authFetch('/api/facilities/bulk-delete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ selection, expectedCount }),
  });
  if (!res.ok) throw new Error(formatApiError('delete facilities', await errorDetail(res)));
  return res.json() as Promise<{ deleted: number; inUse: number | null }>;
}

/** Task 10: one entry from `GET /api/facilities/:id/history` (Task 8's read model over
 *  `audit_events` — apps/server/src/facilities-routes.ts). `before`/`after` are whatever the
 *  writer recorded — a full `FacilityRecord`-shaped object for `facility.create`/`facility.update`/
 *  `facility.import.row`, `null` for the missing half of a create (before) or a delete (after). Not
 *  typed any more precisely than `Record<string, unknown>` — this app mirrors the server's wire
 *  shape rather than sharing a type with it (the same "mirrored, not shared" reasoning `Facility`
 *  itself follows), and the actual key set moves with whatever the writer chose to record. */
export interface FacilityHistoryEntry {
  occurredAt: string;
  /** `null` for a system-authored write (e.g. an import) that never resolved an actor name. */
  actorName: string | null;
  /** One of 'facility.create' / 'facility.update' / 'facility.delete' / 'facility.import.row'.
   *  Not because those are the only actions written with `entityType: 'facility'` — ten distinct
   *  ones are, measured across apps/server, packages/cli and packages/bootstrap — but because the
   *  route also filters `entity_id` to the facility's own id, and only these four ever put a
   *  facility id there (see FacilityHistory.tsx's own comment for the full measurement). Left as
   *  `string`, not a union, for the same "the server is the source of truth for what it wrote"
   *  reasoning as `action` elsewhere in this file (e.g. `RecentPayload`). */
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

/** `GET /api/facilities/:id/history` (`facilities.view`) — newest first, `{ rows: [] }` for an id
 *  that never had one (including a deleted facility — see the route's own doc comment for why that
 *  is deliberately NOT a 404). */
export const getFacilityHistory = (id: string): Promise<{ rows: FacilityHistoryEntry[] }> =>
  apiGet(`/api/facilities/${encodeURIComponent(id)}/history`, 'get facility history');

// `FacilityAdminLevel` is IMPORTED (above, from `@openldr/db/facility-answers`), not
// hand-duplicated — that subpath is dependency-free (no Kysely/pg; see the comment at the top of
// facility-answers.ts), so importing the type doesn't pull the server DB engine into the web
// bundle the way importing `@openldr/db`'s root would. Re-exported here so this module stays the
// one place the rest of the studio app imports facility API types from.
export type { FacilityAdminLevel };

export interface FacilityAdminValueCount {
  /** The observed value, verbatim (never normalised/cased). */
  value: string;
  /** How many facility_registry rows carry this value for the requested level. */
  count: number;
}

/**
 * Distinct, already-seen values for one admin-area column, ranked by frequency with counts —
 * backs the `suggest` field type's suggestions (Task 1/5). `scope` filters by the OTHER admin
 * columns already chosen on the form (e.g. district suggestions scoped by the region already
 * picked); omit a key (or pass a blank value) for "unfiltered at that level". The server is the
 * actual authority on which `level` values are legal (a closed 4-column whitelist — see
 * facilities-routes.ts) — this function does no validation of its own, it only builds the request.
 */
export const listFacilityAdminValues = (
  level: FacilityAdminLevel,
  scope: Partial<Record<FacilityAdminLevel, string>> = {},
): Promise<FacilityAdminValueCount[]> => {
  const params = new URLSearchParams({ level });
  for (const [key, value] of Object.entries(scope)) {
    if (value) params.set(key, value);
  }
  return apiGet(`/api/facilities/admin-values?${params.toString()}`, 'list facility admin values');
};

// Task 4: CSV import (Settings/Facilities page upload). Mirrors the server's FacilityImportResult
// (packages/bootstrap/src/facility-import.ts) verbatim: every counter is always present,
// `duplicates: 0` on a clean import rather than absent, so a caller can never confuse "0 found"
// with "not reported".
// Task 5: a row whose field count did not match the header's — never mapped to columns (see the
// server's facility-csv.ts `QuarantinedRow`). Defined locally, not imported from
// `@openldr/terminology`: this app has no dependency on that package (see `FacilityImportResult`'s
// own doc comment above — the same "mirrored, not shared" reasoning as the rest of this interface).
export interface FacilityImportQuarantinedRow {
  line: number;
  /** The row exactly as it appeared in the operator's file, so they can find and fix it there. */
  raw: string;
  /** Widened to the full `QuarantinedRow['reason']` union (facility-csv.ts) — the CSV-only reasons
   *  (`too_few_fields`/`too_many_fields`) plus the JSONL-release ones a `format: 'jsonl'` request can
   *  also produce (`FacilityImportRequest.format` below). This sheet only ever renders the line/raw
   *  text, never branches on which reason it is, so accepting the wider union costs nothing here. */
  reason: 'too_few_fields' | 'too_many_fields' | 'malformed_json' | 'unknown_record_type' | 'duplicate_meta';
}

/** Mirrors the server's `RowError` (packages/terminology/src/facility-csv.ts): a coordinate the
 *  parser could not accept. One entry PER FIELD, not per row — see `FacilityImportResult.invalid`. */
export interface FacilityImportRowError {
  line: number;
  field: 'latitude' | 'longitude';
  reason: 'not_a_number' | 'out_of_range' | 'incomplete_pair';
  raw: string;
}

/** One row of a per-bucket reconciliation sample, identifying the facility without shipping the
 *  whole record — mirrors the server's `FacilitySample` (facility-import.ts). */
export interface FacilitySample {
  id: string;
  nationalCode: string | null;
  name: string;
}

/** A `changed` sample additionally carries which fields differ — mirrors the server's
 *  `FacilityChangeSample`. Only fields that actually differ appear here. */
export interface FacilityChangeSample extends FacilitySample {
  diff: { field: string; before: unknown; after: unknown }[];
}

// Task 7 (known gap closed): this used to stop at 'duplicate-columns' | 'quarantined-rows', which
// predates the column-map work — the server's own `FacilityImportBlockedReason`
// (packages/bootstrap/src/facility-import.ts) gained 'column-map' in Task 3. A hand-mirrored type
// like this one does not fail typecheck when the server adds a value; it only reads wrong at
// runtime, which is exactly the class of drift this mirror exists to avoid.
export type FacilityImportBlockedReason =
  'duplicate-columns' | 'column-map' | 'unknown-columns' | 'quarantined-rows' | null;

/** Mirrors the server's `FacilityReleaseMeta` (packages/terminology/src/facility-release.ts) — a
 *  JSONL release's own header line, verbatim. Always `null` on `FacilityImportResult.meta` for a
 *  plain CSV import, which has no release header at all. */
export interface FacilityReleaseMeta {
  country: string | null;
  version: string | null;
  publishedAt: string | null;
  rowCount: number | null;
  deletionCount: number | null;
}

/** Mirrors the server's `ControlledField` (packages/bootstrap/src/facility-controlled-fields.ts) —
 *  the three facility columns rewritten to a canonical code via `term_mappings` on import. */
export type ControlledField = 'level' | 'status' | 'country';

// Task 7: mirrors the server's `ColumnMapError`/`ColumnMapErrorReason`/`FacilityColumnMap`
// (packages/terminology/src/facility-csv.ts) — "mirrored, not shared", same reasoning as
// `FacilityImportResult` below (this app has no dependency on that package).
export type ColumnMapErrorReason =
  | 'duplicate_target' | 'constant_collision' | 'unknown_target' | 'missing_required';

/** One problem with a `FacilityColumnMap`, reported so an operator can fix it without a second
 *  round trip — `validateColumnMap` (server-side) always returns every problem, never just the
 *  first. */
export interface ColumnMapError {
  reason: ColumnMapErrorReason;
  /** The header (or, for a constant/required error, the field) the problem is about, spelled as
   *  the operator wrote it. */
  subject: string;
  /** The contract field involved. */
  target: string;
  /** The other header/field, when the problem is a collision between two things. */
  other?: string;
}

/** How a file's own headers map onto the 16-field import contract. `columns` keys are headers AS
 *  THEY APPEAR IN THE FILE — the operator matches what they see, not a lowercased copy. */
export interface FacilityColumnMap {
  /** file header -> contract field */
  columns: Record<string, string>;
  /** contract field -> literal value written on every row (e.g. `country: 'ZMB'`) */
  constants?: Record<string, string>;
  /** file headers deliberately carried into `extras` rather than mapped */
  extras?: string[];
}

// A2a (FAC-P1-03/05, whole-branch review): this interface used to stop at `created`/`updated` —
// flat counts a dry-run preview reported as `0` before this task, which read as "nothing to do"
// rather than "not computed". It now mirrors the server's FacilityImportResult FIELD FOR FIELD
// (facility-import.ts) — see that file's own docblock on each field for the reasoning; this comment
// only records the ONE thing worth restating here: `conflict`/`absent` are `number | null`, and
// `null` means NOT EVALUATED. Rendering `null` as `0` anywhere in this app is exactly the defect
// this task exists to remove — see ImportFacilitiesSheet.tsx's rendering of these two fields.
export interface FacilityImportResult {
  parsed: number;
  skipped: number;
  unknownColumns: string[];
  /** Headers appearing more than once — see the server's `FacilityCsvResult.duplicateColumns`.
   *  Non-empty ⇒ apply is always blocked; there is no override (unlike `quarantined` below). */
  duplicateColumns: string[];
  /** Problems with the column map itself (Task 1's `validateColumnMap`), ALL of them, so one fix
   *  pass repairs the file. Non-empty ⇒ nothing imported, same reasoning as `duplicateColumns`
   *  above — `blockedReason` reads `'column-map'` whenever this is non-empty. Always `[]` when the
   *  request carried no `columnMap` at all. */
  columnMapErrors: ColumnMapError[];
  /** Structurally malformed rows, never mapped to columns — see `FacilityImportQuarantinedRow`.
   *  Non-empty ⇒ apply is blocked unless the caller sets `allowMalformedRows`. */
  quarantined: FacilityImportQuarantinedRow[];
  /** Per-field coordinate errors (facility-csv.ts's `RowError`). CT-3: rendered by
   *  ImportFacilitiesSheet.tsx with line numbers, alongside the `allowInvalidCoordinates` override —
   *  the same idiom as `unknownColumns`/`quarantined` above. */
  invalid: FacilityImportRowError[];
  duplicates: number;
  /** Whether the server refused to apply this file — the server's OWN answer, mirrored from
   *  `@openldr/bootstrap`'s `FacilityImportResult.blocked`. Read it; do not rebuild the predicate
   *  out of `duplicateColumns`/`quarantined` here (that is exactly what this field exists to stop). */
  blocked: boolean;
  /** Which of the two block reasons applied, or null when `blocked` is false. `'duplicate-columns'`
   *  has NO override; `'quarantined-rows'` is released by `allowMalformedRows`. */
  blockedReason: FacilityImportBlockedReason;

  // ── What this file would DO to the registry — computed on every call, preview and apply alike
  //    (facility-import.ts's `classifyFacilityRows`). See that file's docblock for the full story. ──
  /** Rows with no existing registry row for their id. */
  create: number;
  /** Existing rows at least one compared field of which differs from what this import would write. */
  changed: number;
  /** Existing rows this import would write nothing new to. */
  unchanged: number;
  /** Existing rows touched since the preview watermark. `null` means NOT EVALUATED — no `runId`
   *  linked this call to a prior preview — never "none". */
  conflict: number | null;
  /** Registry rows for this `nationalSystem` the file does not mention. `null` means NOT
   *  EVALUATED — the caller never declared `completeRelease` — never "none". */
  absent: number | null;
  /** Rows the publisher explicitly declared removed (JSONL only) AND that matched a row this
   *  registry actually holds. Always 0 for a plain CSV import. */
  deleted: number;

  /** Bounded per-bucket samples so an operator can see WHICH rows a count refers to. */
  samples: {
    create: FacilitySample[];
    changed: FacilityChangeSample[];
    conflict: FacilitySample[];
    absent: FacilitySample[];
    deleted: FacilitySample[];
  };

  /** What was actually WRITTEN, as opposed to what was classified above — all three 0 on a preview.
   *  ⛔ NESTED deliberately: `result.create` (classified) vs `result.written.created` (written) are
   *  easy to confuse if they sit at the same level — see facility-import.ts's docblock. Always read
   *  `written.created`/`written.updated`, never a flat `created`/`updated` (removed from this
   *  interface — the server no longer sends them at the top level).
   *
   *  `retired` is how many registry rows this apply actually flipped to `'inactive'` — the MUTATION,
   *  as distinct from `deleted`/`absent` above, which are what the file DESCRIBES. The two differ
   *  whenever policy says so: `onAbsent: 'report'` (the default) reports a non-zero `absent` and
   *  retires none of it. */
  written: { created: number; updated: number; retired: number };
  /** Echoes `FacilityImportRequest.runId` — null when the request carried none. An APPLY that wants
   *  `conflict` evaluated must send back the `runId` a prior PREVIEW returned here. */
  runId: string | null;
  /** False when this `nationalSystem` matches no existing registry row — i.e. this import creates a
   *  NEW register identity. Informational only; never blocks anything. */
  knownNationalSystem: boolean;

  // ── The release header, and what it declares (FAC-P1-03) — mirrors facility-import.ts. ──────────
  /** A JSONL release's `meta` line, verbatim. Always `null` for CSV, which has no release header. */
  meta: FacilityReleaseMeta | null;
  /** Where `meta`'s declared counts disagree with what was actually parsed — e.g. "the release
   *  declares 13 000 rows, we parsed 12 998". Reported, never fatal. Always `[]` for CSV. */
  countMismatch: { field: 'rowCount' | 'deletionCount'; declared: number; parsed: number }[];
  /** `FacilityImportRequest.releaseVersion` when the caller supplied one, otherwise the release's
   *  own `meta.version`, otherwise null. Provenance only. */
  releaseVersion: string | null;

  // ── Controlled fields (FAC-P1-05) — mirrors facility-import.ts. ──────────────────────────────────
  /** Per controlled field (`level`/`status`/`country`), the distinct raw source values that resolved
   *  to no canonical code. A warning, never a block — the raw value is still written as-is. */
  unmapped: Record<ControlledField, string[]>;
  /** Controlled fields whose canonical value set is not seeded on this install (or `deps.admin` was
   *  omitted server-side), so no value of theirs could be classified mapped/unmapped at all. */
  notValidated: ControlledField[];
}

// B1 Task 9: the picklist `ImportFacilitiesSheet`'s national-system `Select` renders — the ONLY
// spellings `POST /api/facilities/import` (and /import/upload) will accept from this point on (see
// `@openldr/db`'s `resolveFacilityRegisterForImport`). Mirrors `@openldr/db`'s `FacilityRegisterSource`
// field-for-field, same "mirrored, not shared" reasoning as `FacilityImportResult` above (this app
// has no dependency on `@openldr/db`).
export interface FacilityRegisterSource {
  id: string;
  /** The canonical URI — what the sheet actually SENDS as `nationalSystem`. Never the display
   *  `name` below; sending that would re-open the exact fork this slice exists to close (see
   *  ImportFacilitiesSheet.tsx's own comment on its Select). */
  url: string;
  name: string;
  code: string;
  version: string | null;
  jurisdiction: string | null;
  contact: string | null;
  publisherId: string | null;
  active: boolean;
}

/** The body `POST /api/facilities/import/sources` takes — the CREATE input, not the list shape
 *  above. `url` is the canonical URI the register will forever be known by (it is what every future
 *  import sends as `nationalSystem` and what `idFor` hashes into each facility's permanent id), so
 *  it is the one field here that can never be corrected later. `active` is absent deliberately: the
 *  route always creates an active register — see `createFacilityImportSource` below. */
export interface FacilityRegisterSourceInput {
  url: string;
  name: string;
  code: string;
  version?: string | null;
  jurisdiction?: string | null;
  contact?: string | null;
  publisherId?: string | null;
}

/** `GET /api/facilities/import/sources` — active registers only (the route's own default), ordered
 *  by name. Excludes an INACTIVE register — the picklist must never offer a spelling the import
 *  routes would then refuse. `createFacilityImportSource` below always writes a fresh row with
 *  `active: true` (mirroring `FacilityRegisterSourceStore.create`'s own hardcoded `active: true`),
 *  and this slice adds no route that can flip it back to `false` — so today the only way a row is
 *  ever excluded here is a register created before this app existed at all (a pre-existing
 *  `coding_systems` row this slice never touches) or a direct database edit, not anything this
 *  app's own UI can cause. */
export const listFacilityImportSources = (): Promise<FacilityRegisterSource[]> =>
  apiGet<{ rows: FacilityRegisterSource[] }>('/api/facilities/import/sources', 'list facility import sources')
    .then((r) => r.rows);

// ── Task 7: offline column-mapping suggestions (Task 4's route, Task 2's engine) ────────────────

/** Mirrors the server's `ColumnSuggestion` (packages/bootstrap/src/facility-mapping-suggest.ts). */
export interface ColumnSuggestion {
  /** The header exactly as it appears in the file. */
  header: string;
  /** Best first. EMPTY when the engine deliberately declined to guess — never render that as a
   *  failure, see that file's own docblock. */
  candidates: {
    target: string;
    display: string | null;
    score: number;
    confidence: 'exact' | 'likely' | 'weak';
  }[];
}

/** `POST /api/facilities/import/suggest-map` — only the file's first line is sent server-side to a
 *  pure, offline ranking function; nothing here writes anything. */
export const suggestColumnMap = (csv: string): Promise<{ headers: string[]; columns: ColumnSuggestion[] }> =>
  authFetch('/api/facilities/import/suggest-map', jbody({ csv }, 'POST'))
    .then((r) => okJson<{ headers: string[]; columns: ColumnSuggestion[] }>(r, 'suggest column map'));

// ── Task 5 (mapping-answers-back, Slice B): one column's values, so the mapping step can check a
// single field without validating the whole register (Task 2's route). ────────────────────────────

export interface FacilityImportColumnValues {
  header: string;
  values: string[];
  distinct: number;
  /** `distinct` exceeded the cap, so `values` is a sample, not the whole column. On its own this
   *  says nothing about the mapping: hundreds of distinct values is a defect only for a field
   *  bound to a small vocabulary (`level`/`status`/`country`), and the expected shape for a
   *  free-text field such as `name` or `national_code`. The caller decides which one applies. */
  truncated: boolean;
}

/** `GET /api/facilities/import/runs/:id/columns/:header/values`. That column's distinct
 *  non-empty values, capped at `limit`. Reads the ONE stored file column, never the whole
 *  register: this is what lets a single mapping row be checked on its own. */
export const readFacilityImportColumnValues = (
  runId: string,
  header: string,
  limit = 200,
): Promise<FacilityImportColumnValues> =>
  authFetch(
    `/api/facilities/import/runs/${encodeURIComponent(runId)}/columns/${encodeURIComponent(header)}/values?limit=${limit}`,
  ).then((r) => okJson<FacilityImportColumnValues>(r, 'read column values'));

// ── Task 8: value-mapping suggestions and writes (Task 4's route/Task 2's engine; Task 6's route) ──

/** Mirrors the server's `ValueSuggestion` (packages/bootstrap/src/facility-mapping-suggest.ts) — the
 *  same `Suggestion` candidate shape `ColumnSuggestion` above uses, but ranked against one
 *  controlled field's bound value set rather than the 16 contract fields. */
export interface ValueSuggestion {
  /** The raw source value exactly as it appears in the file. */
  value: string;
  /** Best first. EMPTY when the engine deliberately declined to guess — same meaning as
   *  `ColumnSuggestion.candidates`, never render an empty list as a failure. */
  candidates: {
    /** A code from the field's bound value set. */
    target: string;
    display: string | null;
    score: number;
    confidence: 'exact' | 'likely' | 'weak';
  }[];
}

/** `POST /api/facilities/import/suggest-values` — ranked candidates for one controlled field's
 *  unmapped raw values, drawn from that field's own bound value set expansion.
 *
 *  `notValidated` mirrors what it means on `FacilityImportResult.notValidated` for this one field:
 *  the value set is not seeded on this install, so nothing exists to rank against at all — every
 *  entry in `values` comes back with `candidates: []`, and that emptiness must be read as "could not
 *  be checked", never as "the engine tried and found nothing" (see `ColumnSuggestion`'s own note). */
/** One code from a controlled field's bound value set. */
export interface ValueSetOption {
  code: string;
  display: string | null;
}

/** ⛔ `options` and `candidates` are NOT the same list. `candidates` is what the ranker thinks a
 *  raw value looks like, and it is legitimately EMPTY when nothing resembles it: `Functional`
 *  scores against none of active/suspended/inactive. `options` is the whole value set, which is
 *  what an operator picks from when the ranker has nothing to say. Rendering only candidates left
 *  the most obvious mapping in a national export unexpressible. */
export const suggestValueMappings = (
  field: ControlledField, values: string[], nationalSystem: string,
): Promise<{ values: ValueSuggestion[]; options: ValueSetOption[]; notValidated: boolean }> =>
  authFetch('/api/facilities/import/suggest-values', jbody({ field, values, nationalSystem }, 'POST'))
    .then((r) => okJson<{
      values: ValueSuggestion[]; options: ValueSetOption[]; notValidated: boolean;
    }>(r, 'suggest value mappings'));

/** Mirrors the server's `ValueMappingEntry` (packages/bootstrap/src/facility-value-mappings.ts) — one
 *  raw-string -> canonical-code decision. */
export interface ValueMappingEntry {
  field: ControlledField;
  /** The source value exactly as the parser produced it. `resolveControlledFields` looks it up by
   *  exact string, so a differently-spaced copy would never resolve. */
  rawValue: string;
  /** A code from the field's bound value set. Exactly one of `toCode` and `ignore` is set, never
   *  both and never neither; the server rejects either violation with 400. */
  toCode?: string;
  /** Writes an UNMAPPED-FROM row instead of a code. `level` only; the server 400s on another field. */
  ignore?: true;
}

/** `POST /api/facilities/import/value-mappings` — `ColumnMapStep`'s Save action. Validates every
 *  entry against its field's value set BEFORE writing any of them; refuses with 400 (writing
 *  nothing) on the first `toCode` that is not in that set. `written`/`superseded` mirror the server's
 *  `SaveValueMappingsResult` (facility-value-mappings.ts) — `superseded` lists the mapping ids
 *  deactivated because they were the previous active mapping for the same raw value. */
export const writeFacilityValueMappings = (
  nationalSystem: string, mappings: ValueMappingEntry[],
): Promise<{ written: number; superseded: string[] }> =>
  authFetch('/api/facilities/import/value-mappings', jbody({ nationalSystem, mappings }, 'POST'))
    .then((r) => okJson<{ written: number; superseded: string[] }>(r, 'write facility value mappings'));

/** A collision carries the concept it hit, so the caller can offer that instead of a second one. */
export interface FacilityTypeCollision { code: string; display: string | null }

/** `POST /api/facilities/import/facility-types`. `AddFacilityTypeDialog`'s own save action. Adds a
 *  new `level` concept to one register, from the mapping step's own "Add as a new type" option. A
 *  409 carries the concept the new display would have collided with, so the dialog can tell the
 *  operator to map to that instead of adding a second one. */
export const addFacilityType = (
  nationalSystem: string, display: string,
): Promise<{ code: string; system: string; valueSetUrl: string }> =>
  authFetch('/api/facilities/import/facility-types', jbody({ nationalSystem, display }, 'POST'))
    .then(async (r) => {
      if (r.status === 409) {
        const body = await r.json() as { error: string; collidesWith: FacilityTypeCollision };
        throw Object.assign(new Error(body.error), { collidesWith: body.collidesWith });
      }
      return okJson<{ code: string; system: string; valueSetUrl: string }>(r, 'add facility type');
    });

/** `POST /api/facilities/import/sources` — the ONLY way a fresh install ever gets a register the
 *  import sheet's `Select` can offer (review fix, B1 Task 9: the route existed and was tested, but
 *  nothing in the studio ever called it, so a fresh install's picklist was permanently empty and
 *  facility import was unreachable from the UI). Backs the ⋯ menu's "Register a source" item
 *  (`RegisterSourceDialog.tsx`), never a standalone button — see ui-actions-in-dots-menu. */
export const createFacilityImportSource = (input: FacilityRegisterSourceInput): Promise<FacilityRegisterSource> =>
  authFetch('/api/facilities/import/sources', jbody(input, 'POST'))
    .then((r) => okJson<FacilityRegisterSource>(r, 'register a facility source'));

export interface FacilityImportRequest {
  csv: string;
  /** Which national register these codes belong to (HFR/MFL/etc). Required — the server never
   *  defaults this to a hardcoded register (see facilities-routes.ts). */
  nationalSystem: string;
  /** Import despite unrecognised columns, carrying them into each row's extras. */
  allowUnknownColumns?: boolean;
  /** Task 5: import despite structurally malformed (quarantined) rows — the explicit "I have seen
   *  the line numbers, import the rest" override, mirroring `allowUnknownColumns` above. There is
   *  no equivalent override for duplicate headers (see `FacilityImportResult.duplicateColumns`). */
  allowMalformedRows?: boolean;
  /** The caller opts IN to writing. Omitted/false ⇒ dry run: parse and report, write NOTHING. */
  apply?: boolean;
  /** A2a: links this call to the run a PRIOR standalone preview created (`FacilityImportResult.runId`
   *  echoed back on that preview's response). Omit on the preview call itself — the server mints the
   *  run then. An APPLY sent WITHOUT the linked `runId` reports `conflict: null` (not evaluated) —
   *  see the server route's own comment on why it never invents one on the caller's behalf. */
  runId?: string;
  /** Which shape `csv` is. Default `'csv'`. CT-3 (whole-branch review): the sheet now offers a
   *  CSV/JSONL format Select (ImportFacilitiesSheet.tsx) and sends this on every preview AND apply —
   *  it used to be mirrored-for-completeness only, never actually set by this app, which is exactly
   *  what made `completeRelease`/`onAbsent` below structurally unreachable from the browser. */
  format?: 'csv' | 'jsonl';
  /** Declares `csv` a COMPLETE release of this register — only then can a row's absence from it mean
   *  anything (`FacilityImportResult.absent`). CT-3: the sheet now offers a "this file is a complete
   *  release" checkbox and sends this on every preview AND apply, so `absent` is populated whenever
   *  the operator actually declares one. */
  completeRelease?: boolean;
  /** What to do with rows this file explicitly declared removed (JSONL only). */
  onDeleted?: 'retire' | 'report';
  /** What to do with rows merely absent from a complete release. */
  onAbsent?: 'retire' | 'report';
  /** What to do with a row the server classified `conflict` — touched by someone else between the
   *  preview this apply's `runId` points at and this apply itself. Default `'skip'`.
   *
   *  ⛔ A fresh PREVIEW's own `conflict` is ALWAYS `null` — `previewedAt` is only ever set from a
   *  PRIOR preview's watermark (see `runId` above), and a standalone preview has none to compare
   *  against. Gating this control on "`conflict` is a non-zero number" (the shape this comment used
   *  to describe) could therefore never actually show it: that number never arrives until AFTER an
   *  apply has already run. The sheet instead offers the `onConflict` select whenever a preview has
   *  minted a `runId` at all — the operator picks skip/overwrite BEFORE applying, since only the
   *  apply itself (carrying that `runId`) can discover whether a conflict exists (see
   *  ImportFacilitiesSheet.tsx's `onConflict` select, shown beside the `onDeleted`/`onAbsent` ones,
   *  and the apply-result rendering of `FacilityImportResult.conflict`/`samples.conflict`). */
  onConflict?: 'skip' | 'overwrite';
  /** Recorded on the run for its own history; never read by `importFacilities` itself. The sheet's
   *  optional "release version" input (ImportFacilitiesSheet.tsx) feeds this. */
  releaseVersion?: string;
  /** CT-3 (whole-branch review): the third member of the `allowUnknownColumns`/`allowMalformedRows`
   *  override family — see `@openldr/bootstrap`'s `FacilityImportOptions.allowInvalidCoordinates` for
   *  why a row failing coordinate validation is otherwise dropped from the parse entirely. Unlike
   *  `allowMalformedRows`, toggling this DOES re-run the preview (mirroring `allowUnknownColumns`):
   *  it changes which rows land in `records` and therefore `create`/`changed`/`unchanged`, not merely
   *  whether Apply is allowed to proceed. */
  allowInvalidCoordinates?: boolean;
  /** Task 8: how this file's own headers map onto the 16-field contract (`ColumnMapStep.tsx`) —
   *  CSV only, per `FacilityColumnMap`'s own doc comment; a JSONL release is already in the
   *  contract's shape and the parser ignores this for one rather than erroring. Sent on every
   *  preview AND every apply, same discipline `format`/`completeRelease` already follow: a preview
   *  and an apply that parse the file differently is a bug this sheet has learned before (see
   *  `ImportFacilitiesSheet.tsx`'s own comment on `format`). Omitted rather than sent empty when the
   *  operator has not actually mapped, constant-filled or extra'd anything yet — an empty-but-present
   *  map would still trip `missing_required` for `national_code`/`name` the moment the server honours
   *  this field, which is a decision nobody made. */
  columnMap?: FacilityColumnMap;
}

export const importFacilitiesCsv = (body: FacilityImportRequest): Promise<FacilityImportResult> =>
  authFetch('/api/facilities/import', jbody(body, 'POST')).then((r) => okJson<FacilityImportResult>(r, 'import facilities'));

// ── A2b: the BACKGROUND import (upload → validate → confirm → apply) ──────────────────────────────
//
// The second door into the same importer. `importFacilitiesCsv` above carries the register in a JSON
// body and does the whole job inside one HTTP request, which is why the server bounds it (8 MB, and
// 2 000 rows for an apply). This path streams the file to blob storage, mints a run row, and lets a
// worker do the work — so a national register is not bounded by a request deadline at all.

/** Mirrors `@openldr/db`'s `FacilityImportRunStatus` (packages/db/src/facility-import-run-states.ts)
 *  — the whole lifecycle, `previewed` included. `previewed` is the INLINE path's own state and an
 *  uploaded run never enters it; it is listed because `GET /api/facilities/import/runs/:id` answers
 *  for both kinds of run. */
export type FacilityImportRunStatus =
  | 'queued' | 'validating' | 'awaiting_confirmation' | 'confirmed' | 'applying'
  // Task 2 (facility-import-data-stage, Slice A): a `validate=false` upload mints a run here
  // instead of `queued`, so it sits with no column map and no worker claim until something asks
  // for a real check. See `uploadFacilityImport`'s own `validate` parameter.
  | 'stored'
  | 'previewed' | 'applied' | 'failed' | 'cancelled'
  // Cut by restarts too many times in one phase: holds its register and waits for Continue
  // (design 2026-11-18-interrupted-jobs, review R8).
  | 'interrupted';

/** One `facility_import_runs` row as `GET /api/facilities/import/runs/:id` returns it — mirrors the
 *  server's `FacilityImportRun` field for field, the same "mirrored, not shared" reasoning as
 *  `FacilityImportResult` above (this app has no dependency on `@openldr/db`).
 *
 *  ⚠ `summary` is typed `unknown` server-side, and both writers put a `FacilityImportResult` there:
 *  the validate phase stores `importFacilities`' dry-run result, the apply phase stores its applied
 *  one (see packages/bootstrap/src/facility-import-worker.ts's `completeValidation`/`finish` calls).
 *  It is `null` on a run that has not reached either point, and on a `failed`/`cancelled` run.
 *
 *  ⚠ `total` stays null until a worker knows one, and the apply worker publishes counts ONLY for a
 *  register of at least 5 000 rows (its measured `PER_ROW_PROGRESS_MIN_ROWS`). For most runs there
 *  is no denominator at all — `phase` is the field that is always there. */
export interface FacilityImportRunView {
  /** Each time a restart cut this run and it carried on (design 2026-11-18-interrupted-jobs). */
  interruptions?: JobInterruption[];
  id: string;
  nationalSystem: string;
  sourceFormat: 'csv' | 'jsonl';
  /** Where the uploaded file lives; null for an inline preview, which stores nothing. */
  blobKey: string | null;
  fileHash: string;
  byteSize: number;
  releaseVersion: string | null;
  releasePublishedAt: string | null;
  declaredRowCount: number | null;
  declaredDeletionCount: number | null;
  status: FacilityImportRunStatus;
  /** Free text the worker chooses ('validating', 'applying', …) — not a translated token. */
  phase: string | null;
  processed: number;
  total: number | null;
  previewedAt: string | null;
  summary: FacilityImportResult | null;
  options: Record<string, unknown> | null;
  error: string | null;
  /** The operator asked for a cancel. By itself this stops NOTHING — a worker observes it at its
   *  next phase boundary and cannot interrupt a running transaction. */
  cancelRequested: boolean;
  requestedBy: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

/** Stream a register file to `POST /api/facilities/import/upload` and get back the run it minted.
 *
 *  ⛔ THE FILE IS THE REQUEST BODY — never `await file.text()` and never a JSON envelope. A national
 *  register is tens of megabytes; reading it into a string to POST it puts the whole thing in the
 *  tab's memory, which is exactly what this path exists to avoid. The parameters ride the query
 *  string for that reason (the same shape `uploadTerminologyDistribution` above uses).
 *
 *  XHR rather than `fetch` for the one thing fetch cannot do: upload progress.
 *
 *  ⚠ Deliberately UNLIKE `uploadTerminologyDistribution`, which resolves `{ jobId: '' }` when it
 *  cannot parse a 2xx body — a caller then polls a job id that does not exist and sees nothing. A
 *  2xx with no usable run id is a failure here and is reported as one.
 *
 *  `onProgress` is called with a fraction in [0, 1] while the browser can measure the transfer, and
 *  with `null` when it cannot (`ProgressEvent.lengthComputable` false — no `Content-Length` the
 *  browser will admit to). ⛔ `null` is NOT `0`: a caller that collapsed the two would sit on
 *  "Uploading… 0%" for the whole of a 64 MiB transfer, which is a measurement nobody took rendered
 *  as one that was. */
/** What `POST /api/facilities/import/upload` answers. The four optional fields come back for an
 *  Excel workbook only: the server converted its first sheet to CSV, and this is the one place the
 *  sheet learns the workbook's columns, because a browser cannot unzip it to read a header row. */
export interface FacilityImportUploadResult {
  runId: string;
  headers?: string[];
  columns?: ColumnSuggestion[];
  sheetName?: string;
  sheetCount?: number;
}

/** The largest Excel workbook the upload route accepts. A copy of `FACILITY_IMPORT_MAX_XLSX_BYTES`
 *  (`packages/bootstrap/src/facility-xlsx.ts`), kept so the sheet can refuse on Source instead of
 *  after sending 20 MB. The server's own check is the one that binds. */
export const FACILITY_IMPORT_MAX_XLSX_BYTES = 20 * 1024 * 1024;

export function uploadFacilityImport(
  p: {
    file: File; nationalSystem: string; format: 'csv' | 'jsonl' | 'xlsx'; releaseVersion?: string | null;
    /** Declares the file a COMPLETE release of this register — see `FacilityImportRequest.
     *  completeRelease`. Sent on the query string and stored in the run's `options`, where the
     *  worker's validate spreads it into `importFacilities`; without it a background run reports
     *  `absent: null` (NOT EVALUATED) whatever the file actually is. */
    completeRelease?: boolean;
    /** The two overrides that change how the file PARSES, and they belong to the UPLOAD for the same
     *  reason `completeRelease` does: the worker's validate is what turns records into the summary an
     *  operator reads, so a flag arriving at CONFIRM time would make the apply classify a different
     *  record set than the one that was approved — which the confirm route refuses outright (see its
     *  parse-override gate). Sending them here is the only way the browser can ever apply a register
     *  that needs one. `allowMalformedRows` is deliberately NOT here: it changes only the `blocked`
     *  verdict, never the parse, so it stays the confirm's. */
    allowUnknownColumns?: boolean;
    allowInvalidCoordinates?: boolean;
    /** Task 8b: how this file's own headers map onto the 16-field contract — the SAME parse-changing
     *  family as the two flags above, and belongs here for the identical reason: the route reads it
     *  off the query string, JSON-encoded (`facilities-routes.ts`'s `columnMapRaw`/`ColumnMapSchema`),
     *  and stores it on the run's `options` before validate ever runs. Sent only when the caller has
     *  a real map to send — `ImportFacilitiesSheet.tsx`'s `hasColumnMapContent` decides that, the same
     *  guard `confirmOptionsFor` already applies to the inline door's own `columnMap`. */
    columnMap?: FacilityColumnMap;
    /** Fix for Task 4's reachability regression: Source now stores the file ahead of Mapping, and
     *  this is how it asks the upload not to validate yet. Sent as `validate=false` on the query
     *  string only when the caller passes `false` explicitly. Every other caller (Mapping's own
     *  upload, the CLI, any script) keeps upload-and-validate, which is the server's own default
     *  (see `facilities-routes.ts`'s `storeOnly`). `true` is never sent: it is already the
     *  server's default and a caller that wants it can simply omit the field. */
    validate?: boolean;
  },
  onProgress?: (fraction: number | null) => void,
): Promise<FacilityImportUploadResult> {
  return new Promise((resolve, reject) => {
    const params = new URLSearchParams({ nationalSystem: p.nationalSystem, format: p.format });
    if (p.releaseVersion) params.set('releaseVersion', p.releaseVersion);
    if (p.validate === false) params.set('validate', 'false');
    // Sent only when the operator actually declared one. The route reads this parameter
    // three-valued (`ownBoolean`, facilities-routes.ts) and leaves the key out of the run's stored
    // `options` entirely when it is absent — so an undeclared release records no declaration at all
    // rather than a `false` nobody chose.
    if (p.completeRelease) params.set('completeRelease', 'true');
    // Same three-valued idiom, same reason: an override nobody asked for must leave no key in the
    // run's stored `options` at all, because that record is what the confirm gate later compares
    // against — a `false` written there is a decision nobody made.
    if (p.allowUnknownColumns) params.set('allowUnknownColumns', 'true');
    if (p.allowInvalidCoordinates) params.set('allowInvalidCoordinates', 'true');
    // JSON-encoded, matching `columnMapRaw`'s `JSON.parse` on the server. Omitted entirely when the
    // caller has no map — an empty object is not the same as no map (see `hasColumnMapContent`).
    if (p.columnMap) params.set('columnMap', JSON.stringify(p.columnMap));
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/facilities/import/upload?${params.toString()}`);
    // Both are accepted by the route's passthrough parser; naming the real one keeps the stored
    // object's content type honest for anyone who later reads it out of the bucket.
    xhr.setRequestHeader('content-type', p.format === 'csv' ? 'text/csv' : 'application/octet-stream');
    const token = getAccessToken();
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    // `null` when the browser cannot measure the transfer — see this function's doc comment. The
    // caller renders an indeterminate "Uploading…" for that, never a frozen 0%.
    xhr.upload.onprogress = (e) => { onProgress?.(e.lengthComputable ? e.loaded / e.total : null); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const body = JSON.parse(xhr.responseText) as FacilityImportUploadResult;
          if (typeof body.runId === 'string' && body.runId !== '') { resolve(body); return; }
        } catch { /* fall through to the rejection below */ }
        reject(new Error('the upload was accepted but no import run id came back'));
        return;
      }
      // The server's own message where there is one — the 413 body ("…exceeds the N-byte upload
      // limit") is what the sheet turns into plain language.
      let msg = `upload failed (${xhr.status})`;
      try {
        const j = JSON.parse(xhr.responseText) as { error?: unknown };
        if (typeof j?.error === 'string' && j.error !== '') msg = j.error;
      } catch { /* keep the status-code fallback */ }
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error('network error during upload'));
    xhr.send(p.file);
  });
}

export const getFacilityImportRun = (id: string): Promise<FacilityImportRunView> =>
  apiGet(`/api/facilities/import/runs/${encodeURIComponent(id)}`, 'get facility import run');

/** The operator's decision, as `POST /api/facilities/import/runs/:id/confirm` takes it.
 *
 *  ⛔ EVERY FIELD IS OPTIONAL AND STAYS OPTIONAL. The server records only the keys the request
 *  actually carried, precisely so a choice nobody made is never stored as though they had — see that
 *  route's own note. `importFacilities` defaults each of them anyway. */
export interface FacilityImportConfirmOptions {
  onDeleted?: 'retire' | 'report';
  onAbsent?: 'retire' | 'report';
  onConflict?: 'skip' | 'overwrite';
  allowUnknownColumns?: boolean;
  allowMalformedRows?: boolean;
  allowInvalidCoordinates?: boolean;
  /** Task 8: the same map the INLINE door's own VALIDATE parsed the file with
   *  (`ImportFacilitiesSheet.tsx`'s `confirmOptionsFor`) — sent for the reason `allowMalformedRows`
   *  above is: a confirmed apply that re-parses the file without the map it was validated with would
   *  read raw headers instead and refuse the file (`missing_required`), the same class of bug the
   *  file's own comment on `allowMalformedRows` documents.
   *
   *  ⚠ The server's confirm route (`ConfirmSchema`) has no `columnMap` key, deliberately — see that
   *  route's own comment: a map arriving at confirm time would let an apply authorise a record set the
   *  operator never reviewed. `confirmOptionsFor` still sends this key on a background run's confirm
   *  (`ImportFacilitiesSheet.tsx`'s `handleConfirmRun`), but zod strips what it does not know, so it
   *  reaches the server and is silently dropped there — inert, not refused with an error. The map that
   *  actually governs a background run's validate travels on `uploadFacilityImport`'s own `columnMap`
   *  query parameter instead, stored on the run's `options` before validate ever runs — Task 8b closed
   *  that gap for the door that needed it. */
  columnMap?: FacilityColumnMap;
}

/** 202 — the register has NOT been imported when this resolves; a worker will do that. */
export const confirmFacilityImportRun = (
  id: string, options: FacilityImportConfirmOptions,
): Promise<{ runId: string; status: FacilityImportRunStatus }> =>
  authFetch(`/api/facilities/import/runs/${encodeURIComponent(id)}/confirm`, jbody(options, 'POST'))
    .then((r) => okJson<{ runId: string; status: FacilityImportRunStatus }>(r, 'confirm facility import'));

/** `POST /api/facilities/import/runs/:id/revalidate` — check an already-uploaded file again under a
 *  new column map, WITHOUT sending it again.
 *
 *  ⛔ The body carries the operator's decisions and NOTHING that says which file or which register:
 *  those were settled by the upload, and the server drops them from the body anyway. */
export const revalidateFacilityImportRun = (
  id: string,
  body: {
    columnMap?: FacilityColumnMap;
    allowUnknownColumns?: boolean;
    allowInvalidCoordinates?: boolean;
    allowMalformedRows?: boolean;
  },
): Promise<{ runId: string; status: FacilityImportRunStatus }> =>
  authFetch(`/api/facilities/import/runs/${encodeURIComponent(id)}/revalidate`, jbody(body, 'POST'))
    .then((r) => okJson<{ runId: string; status: FacilityImportRunStatus }>(r, 'check this import again'));

/** Ask a run to stop. ⛔ THE TWO OUTCOMES ARE NOT THE SAME ANSWER and a caller must not blur them:
 *
 *  - `'cancelled'` (HTTP 200) — the run was in a state no worker claims, so the server carried the
 *    cancellation out itself. It really is cancelled and its register is released.
 *  - `'requested'` (HTTP 202) — a worker holds the run. The flag is observed only at phase boundaries
 *    and CANNOT interrupt the running transaction, so the import may still finish `applied`.
 *
 *  The outcome is read off the body rather than the status code because both are 2xx and `okJson`
 *  does not expose which one arrived. */
/** Continue on an import that waits after interruptions. */
export const continueFacilityImportRun = (id: string): Promise<void> =>
  authFetch(`/api/facilities/import/runs/${encodeURIComponent(id)}/continue`, { method: 'POST' })
    .then((r) => okJson<unknown>(r, 'continue facility import')).then(() => undefined);

export const cancelFacilityImportRun = (
  id: string,
): Promise<{ runId: string; outcome: 'cancelled' | 'requested' }> =>
  authFetch(`/api/facilities/import/runs/${encodeURIComponent(id)}/cancel`, { method: 'POST' })
    .then((r) => okJson<{ runId: string; outcome: 'cancelled' | 'requested' }>(r, 'cancel facility import'));

// Task 9: observed-facility reconciliation (the Observed tab). Mirrors the server's
// `ResolvedFacility` (packages/bootstrap/src/facility-reconcile.ts) 1:1 — `reportCount` is a field
// on `ResolvedFacility` itself (Task 11, whole-branch review round 2: `resolveObservedFacilities`
// sums it while folding raw groups, so the route no longer runs a second query to join it in). See
// facilities-routes.ts's GET /api/facilities/observed. Already ordered by `reportCount` descending
// server-side; this client does not re-sort.
export interface ObservedFacility {
  /** `diagnostic_reports.source_system` — the ingestion feed, e.g. `webhook-ingest`. Unrelated to
   *  the coding system mappings are authored against (see `resolvedVia` below). */
  sourceSystem: string;
  /** The coding system this row's mappings are keyed on: the wire's `performer_system` when it sent
   *  one, else the feed's own system (`observedSystemForFeed`). A mapping resolves this row only
   *  when its `from_system` equals this value. */
  observedSystem: string;
  /** The performer string EXACTLY as it arrived. Never normalised. */
  sourceCode: string;
  /** `DiagnosticReport.performer[0].display` as observed on the wire (e.g. "Aga Khan") — the human
   *  name for `sourceCode`, distinct from `name` below (the RESOLVED registry facility's name).
   *  Null when the source never supplied one. */
  sourceDisplay: string | null;
  /** `facilities.region`/`facilities.district` (`Organization.address[0].state`/`.district`) for
   *  `sourceCode`, WITHIN `sourceSystem` — location CE already knows about the OBSERVED facility
   *  itself, independent of any curated registry mapping. Lets an operator tell apart DISA's five
   *  facility codes sharing the display "Aga Khan" by district BEFORE mapping any of them. Null
   *  when `facilities` holds no matching row (the common case — most codes arrive with no
   *  `Organization` alongside them) or that row's own address omitted the part. */
  sourceRegion: string | null;
  sourceDistrict: string | null;
  reportCount: number;
  registryId: string | null;
  /** `facility_registry.facility_code` of the resolved row. Disambiguates similarly-named facilities
   *  (e.g. "Dodoma Regional Referral" vs "Dodoma Zonal Lab"). */
  facilityCode: string | null;
  name: string | null;
  level: string | null;
  status: string | null;
  region: string | null;
  district: string | null;
  council: string | null;
  nationalSystem: string | null;
  nationalCode: string | null;
  resolvedVia: 'registry' | 'national' | null;
  /** A GENUINE facility-route mapping (registry, or a proven national register) was authored but
   *  resolves to no live registry row. ⛔ Means exactly this one thing — never true for
   *  `nonFacilityTarget` below (self-mapping report, Fix 1). */
  targetMissing: boolean;
  /** A mapping exists, but its target SYSTEM is not a facility register at all (a self-mapping to
   *  the observed system itself, or an unrelated active system such as LOINC/ICD-10/UCUM). Distinct
   *  from `targetMissing` (a genuine facility-register mapping whose CODE doesn't resolve) and from
   *  "never mapped". See `ResolvedFacility.nonFacilityTarget` in
   *  packages/bootstrap/src/facility-reconcile.ts for the bug this split fixes. */
  nonFacilityTarget: boolean;
  /** Task 10: ACTIVE `SAME-AS` mappings on this code name more than one DISTINCT facility, so
   *  NOTHING resolves — the resolver never picks an arbitrary winner. Duplicate mappings naming the
   *  SAME facility are not a conflict and resolve normally. Mutually exclusive with `resolvedVia`,
   *  and never set alongside `targetMissing`/`nonFacilityTarget`. See `ResolvedFacility.ambiguous`
   *  in packages/bootstrap/src/facility-reconcile.ts. */
  ambiguous: boolean;
}

export const listObservedFacilities = (): Promise<ObservedFacility[]> =>
  apiGet('/api/facilities/observed', 'list observed facilities');

// Mirrors the server's ScanResult/PublishResult (packages/bootstrap/src/facility-reconcile.ts).
// `apply` is opt-in on both — omitted/false is a dry run that writes nothing. Task 9b dropped
// `system` — scan/publish now cover every ingest feed's own coding system in one call.
export interface ScanObservedRequest { apply?: boolean }
export interface ScanObservedResult { discovered: number; created: number; updated: number; systemRegistered: boolean }
export const scanObservedFacilities = (body: ScanObservedRequest = {}): Promise<ScanObservedResult> =>
  authFetch('/api/facilities/scan-observed', jbody(body, 'POST')).then((r) => okJson<ScanObservedResult>(r, 'scan observed facilities'));

export interface PublishFacilitiesRequest { apply?: boolean }
export interface PublishFacilitiesResult {
  resolved: number; unmapped: number; targetMissing: number;
  /** Fix 1: rows filed under `ResolvedFacility.nonFacilityTarget` — counted separately so
   *  `unmapped` never silently absorbs them. */
  nonFacilityTarget: number;
  /** Task 10: rows filed under `ResolvedFacility.ambiguous` — competing active SAME-AS mappings, so
   *  nothing resolved. Counted separately for the same reason as `nonFacilityTarget`. */
  ambiguous: number;
  written: number;
}
export const publishFacilities = (body: PublishFacilitiesRequest = {}): Promise<PublishFacilitiesResult> =>
  authFetch('/api/facilities/publish', jbody(body, 'POST')).then((r) => okJson<PublishFacilitiesResult>(r, 'publish facilities'));

// Mirrors @openldr/bootstrap's LinkMatchingResult (packages/bootstrap/src/facility-link-matching.ts).
export type LinkOutcome = 'linked' | 'already-linked' | 'kept' | 'no-match';
export interface LinkMatchingPair {
  observedSystem: string; code: string; sourceDisplay: string | null; reportCount: number;
  registryId: string | null; name: string | null; outcome: LinkOutcome;
}
export interface LinkMatchingResult {
  registerUrl: string; applied: boolean; counts: Record<LinkOutcome, number>; pairs: LinkMatchingPair[];
}
export const linkMatchingFacilityCodes = (body: { registerUrl: string; apply?: boolean }): Promise<LinkMatchingResult> =>
  authFetch('/api/facilities/link-matching', jbody(body, 'POST')).then((r) => okJson<LinkMatchingResult>(r, 'link matching facility codes'));

// Task 11: what the Facilities chip reads. Mirrors the server's FacilityHealth
// (packages/bootstrap/src/facility-health.ts) 1:1, as returned verbatim by GET /api/facilities/health.
export type FacilityDimensionState = 'current' | 'updating' | 'failed' | 'stale';
export interface FacilityHealth {
  reportDimension: {
    state: FacilityDimensionState;
    lastSuccessAt: string | null;
    rows: number | null;
    error: string | null;
    /** The failed `facility-map-rebuild` job's id — present only when `state === 'failed'`. This is
     *  the ONLY place the chip can get an id to retry: the route this hits has no other listing
     *  endpoint that exposes `facility_jobs` ids. */
    jobId: string | null;
    /** The latest rebuild's cuts (design 2026-11-18-interrupted-jobs, re-review R3). */
    interruptions?: JobInterruption[];
  };
  projection: {
    /** Always `failed.length` — the server derives it from the rows below rather than counting
     *  separately, so the badge and the list behind it cannot disagree. */
    failedCount: number;
    /** One entry per facility whose concept projection is broken, each carrying the job id needed to
     *  retry it. A count alone named no job, so a failed projection could be SEEN but not repaired
     *  from anywhere. */
    failed: { id: string; registryId: string | null; lastError: string | null }[];
  };
}
export const getFacilityHealth = (): Promise<FacilityHealth> =>
  apiGet('/api/facilities/health', 'get facility health');
export const retryFacilityJob = (jobId: string): Promise<void> =>
  authFetch(`/api/facilities/jobs/${encodeURIComponent(jobId)}/retry`, { method: 'POST' })
    .then((r) => okJson<{ ok: boolean }>(r, 'retry facility job')).then(() => undefined);

// Roles / capabilities (capability-based RBAC)
export interface RoleRecord {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  locked: boolean;
  capabilities: string[];
  memberCount: number;
  /** The content pack that made this role, or null for one an admin made. */
  ownerPack?: string | null;
}
/** A plugin permission may carry French and Portuguese text (plan 2026-11-23-plugin-host-2b). */
export interface CapabilityText { label: string; description: string }
export interface CapabilityMeta { key: string; group: string; label: string; description: string; labels?: { fr?: CapabilityText; pt?: CapabilityText } }
/** `plugin` names the installed plugin a group comes from. */
export interface CapabilityGroup { key: string; label: string; plugin?: string; capabilities: CapabilityMeta[] }

export const getMyCapabilities = (): Promise<string[]> =>
  authFetch('/api/me/capabilities').then((r) => okJson<{ capabilities: string[] }>(r, 'get capabilities')).then((x) => x.capabilities);
export const listRoles = (): Promise<RoleRecord[]> => apiGet('/api/roles', 'list roles');

// ── Layout presets ──────────────────────────────────────────────────────────
// Mirrors LayoutPreset / LayoutList in @openldr/bootstrap (layout-presets.ts).
/** `ownerPack`: the content pack that made this layout, or null for one an admin made. */
export interface LayoutPreset { id: string; name: string; startPage: string | null; pages: string[]; roles: string[]; ownerPack?: string | null }
/** `myRoles`: the signed-in user's role slugs from user_roles (what the Roles page assigns). The
 *  sign-in token's roles are not used: they are empty on OIDC and go stale on Keycloak. */
export interface LayoutList { layouts: LayoutPreset[]; roleOrder: string[]; myRoles?: string[] }
export interface LayoutInput { name: string; startPage: string | null; pages: string[]; roles: string[] }
export const listLayouts = (): Promise<LayoutList> => apiGet('/api/layouts', 'list layouts');
export const saveLayout = (id: string | null, input: LayoutInput): Promise<LayoutPreset> =>
  authFetch(id ? `/api/layouts/${encodeURIComponent(id)}` : '/api/layouts', jbody(input, id ? 'PUT' : 'POST'))
    .then((r) => okJson<LayoutPreset>(r, 'save layout'));
export const deleteLayout = (id: string): Promise<void> =>
  authFetch(`/api/layouts/${encodeURIComponent(id)}`, { method: 'DELETE' }).then((r) => okJson<unknown>(r, 'delete layout')).then(() => undefined);

export const getRoleCatalog = (): Promise<{ groups: CapabilityGroup[] }> => apiGet('/api/roles/catalog', 'role catalog');
export const createRole = (input: { name: string; slug?: string; description?: string | null; capabilities: string[] }): Promise<RoleRecord> =>
  authFetch('/api/roles', jbody(input, 'POST')).then((r) => okJson<RoleRecord>(r, 'create role'));
export const updateRole = (id: string, input: { name?: string; description?: string | null; capabilities?: string[] }): Promise<RoleRecord> =>
  authFetch(`/api/roles/${id}`, jbody(input, 'PUT')).then((r) => okJson<RoleRecord>(r, 'update role'));
export const deleteRole = (id: string): Promise<void> =>
  authFetch(`/api/roles/${id}`, { method: 'DELETE' }).then((r) => { if (!r.ok) throw new Error(`delete role failed: ${r.status}`); });
export const getUserRoles = (id: string): Promise<RoleRecord[]> => apiGet(`/api/users/${id}/roles`, 'get user roles');
export const setUserRoles = (id: string, roleIds: string[]): Promise<RoleRecord[]> =>
  authFetch(`/api/users/${id}/roles`, jbody({ roleIds }, 'PUT')).then((r) => okJson<RoleRecord[]>(r, 'set user roles'));


/** A user's data limit (roles part 3): Everything, or Limited to places from the register. */
export type DataScope =
  | { limited: false }
  | { limited: true; facilities: string[]; districts: Array<{ region: string; district: string }>; regions: string[] };
export interface DataScopeChoices {
  regions: string[];
  districts: Array<{ region: string; district: string }>;
  facilities: Array<{ id: string; name: string; region: string | null; district: string | null }>;
}
export const getUserDataScope = (subject: string): Promise<DataScope> =>
  apiGet(`/api/users/${encodeURIComponent(subject)}/data-scope`, 'get user data limit');
export const setUserDataScope = (subject: string, scope: DataScope): Promise<DataScope> =>
  authFetch(`/api/users/${encodeURIComponent(subject)}/data-scope`, jbody(scope, 'PUT')).then((r) => okJson<DataScope>(r, 'set user data limit'));
export const getDataScopeChoices = (): Promise<DataScopeChoices> => apiGet('/api/data-scope/choices', 'list data limit choices');
// Forms
export type FormStatus = 'draft' | 'published' | 'archived';
export interface FormSummary {
  id: string;
  name: string;
  versionLabel: string | null;
  status: FormStatus;
  active: boolean;
  fhirResourceType: string | null;
  targetPages: string[] | null;
  fieldCount: number;
  updatedAt: string;
}
export interface FormDefinition {
  id: string;
  name: string;
  versionLabel: string | null;
  fhirResourceType: string | null;
  fhirVersion?: string | null;
  fhirProfileUrl?: string | null;
  facilityId?: string | null;
  status: FormStatus;
  active: boolean;
  schema: unknown;
  targetPages: string[] | null;
  createdAt: string;
  updatedAt: string;
}
export interface CreateFormInput {
  name: string;
  schema: unknown;
  fhirResourceType?: string | null;
  fhirVersion?: string | null;
  fhirProfileUrl?: string | null;
  facilityId?: string | null;
  versionLabel?: string | null;
  targetPages?: string[] | null;
}
export type UpdateFormInput = CreateFormInput;
export interface PublishFormInput {
  versionLabel?: string | null;
}
export interface FormVersionSummary {
  id: string;
  formId: string;
  version: number;
  versionLabel: string | null;
  name: string;
  fhirResourceType: string | null;
  targetPages: string[] | null;
  publishedAt: string;
  publishedBy: string | null;
}
export interface FormVersion extends FormVersionSummary {
  schema: unknown;
  questionnaire: unknown;
}
export const listForms = (): Promise<FormSummary[]> => apiGet('/api/forms', 'list forms');
export const getForm = (id: string): Promise<FormDefinition> => apiGet(`/api/forms/${id}`, 'get form');
/** Who may open and submit a form, as role ids. An empty list means every role with the permission. */
export interface FormAccess { open: string[]; submit: string[] }
/** The lists plus every role's id, slug and name, so an editor without roles.view can pick roles. */
export interface FormAccessWithRoles extends FormAccess { roles: Array<{ id: string; slug: string; name: string }> }
export const getFormAccess = (id: string): Promise<FormAccessWithRoles> => apiGet(`/api/forms/${id}/access`, 'get form access');
export const setFormAccess = (id: string, access: FormAccess): Promise<FormAccess> =>
  authFetch(`/api/forms/${id}/access`, jbody(access, 'PUT')).then((r) => okJson<FormAccess>(r, 'set form access'));
export const createForm = (i: CreateFormInput): Promise<FormDefinition> =>
  authFetch('/api/forms', jbody(i, 'POST')).then((r) => okJson<FormDefinition>(r, 'create form'));
export const updateForm = (id: string, i: UpdateFormInput): Promise<FormDefinition> =>
  authFetch(`/api/forms/${id}`, jbody(i, 'PUT')).then((r) => okJson<FormDefinition>(r, 'update form'));
export const publishForm = (id: string, i: PublishFormInput = {}): Promise<FormDefinition> =>
  authFetch(`/api/forms/${id}/publish`, jbody(i, 'POST')).then((r) => okJson<FormDefinition>(r, 'publish form'));
export const duplicateForm = (id: string): Promise<FormDefinition> =>
  authFetch(`/api/forms/${id}/duplicate`, jbody({}, 'POST')).then((r) => okJson<FormDefinition>(r, 'duplicate form'));
export const listFormVersions = (id: string): Promise<FormVersionSummary[]> =>
  apiGet(`/api/forms/${id}/versions`, 'list form versions');
export const getFormVersion = (id: string, version: number): Promise<FormVersion> =>
  apiGet(`/api/forms/${id}/versions/${version}`, 'get form version');
export const listStarterPacks = (resourceType: string): Promise<StarterPack[]> =>
  apiGet(`/api/forms/starter-packs?resourceType=${encodeURIComponent(resourceType)}`, 'list starter packs');
export const getStarterPack = (id: string): Promise<StarterPackWithEntries> =>
  apiGet(`/api/forms/starter-packs/${encodeURIComponent(id)}`, 'get starter pack');
/** The pack for a resource type, with its entries, or null when the type has none. Corlix takes the first. */
export async function loadStarterPack(resourceType: string): Promise<StarterPackWithEntries | null> {
  const packs = await listStarterPacks(resourceType);
  return packs.length > 0 ? getStarterPack(packs[0].id) : null;
}
export const restoreFormVersion = (id: string, version: number): Promise<FormDefinition> =>
  authFetch(`/api/forms/${id}/restore/${version}`, jbody({}, 'POST')).then((r) => okJson<FormDefinition>(r, 'restore form version'));
export const setFormStatus = (id: string, status: FormStatus): Promise<FormDefinition> =>
  authFetch(`/api/forms/${id}/status`, jbody({ status }, 'POST')).then((r) => okJson<FormDefinition>(r, 'set form status'));
export const deleteForm = (id: string): Promise<void> => apiDelete(`/api/forms/${id}`, 'delete form');
export const formQuestionnaireUrl = (id: string): string => `/api/forms/${id}/questionnaire`;

/**
 * Fetch a file with the sign-in token, then save it. A plain `<a href download>` link cannot carry the
 * bearer token the API needs, so the server answered 401 and the browser saved nothing, with no message.
 * The server names the file in Content-Disposition; `fallbackName` is used when it does not.
 */
async function downloadWithAuth(path: string, fallbackName: string, what: string): Promise<void> {
  const res = await authFetch(path, { method: 'GET' });
  if (!res.ok) throw new Error(formatApiError(what, await errorDetail(res)));
  const blob = await res.blob();
  const match = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = match?.[1] ?? fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
export const downloadFormQuestionnaire = (id: string, name: string): Promise<void> =>
  downloadWithAuth(formQuestionnaireUrl(id), `${name || 'form'}.questionnaire.json`, 'export form');
export const downloadWorkflowDatasetCsv = (name: string): Promise<void> =>
  downloadWithAuth(`/api/workflows/datasets/${encodeURIComponent(name)}.csv`, `${name}.csv`, 'download dataset');
export async function exportFormBundle(id: string): Promise<void> {
  const r = await authFetch(`/api/forms/${encodeURIComponent(id)}/export-bundle`, { method: 'GET' });
  if (!r.ok) throw new Error(`export failed: ${r.status}`);
  const blob = await r.blob();
  const disposition = r.headers.get('Content-Disposition') ?? '';
  const match = /filename="([^"]+)"/.exec(disposition);
  const filename = match?.[1] ?? `${id}.zip`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}
/** A refused submission: the requisition number is already held by another entry of this form.
 *  `message` is the server's sentence. `entry` is the entry that holds the number. */
export class FormEntryRepeatError extends Error {
  constructor(message: string, readonly entry: { id: string; entryKey: string | null; enteredAt: string; enteredByName: string }) {
    super(message);
    this.name = 'FormEntryRepeatError';
  }
}

/** Throws FormEntryRepeatError on a repeated requisition number. The route also answers 409 when the
 *  ingest workflow is off, with another body, so only `error: 'entry-repeat'` counts as a repeat. */
export async function submitFormResponse(id: string, answers: unknown): Promise<{ entryId?: string } & Record<string, unknown>> {
  const r = await authFetch(`/api/forms/${id}/responses`, jbody({ answers }, 'POST'));
  if (r.status === 409) {
    const body = await r.clone().json().catch(() => null) as { error?: unknown; message?: unknown; entry?: unknown } | null;
    if (body?.error === 'entry-repeat' && body.entry && typeof body.message === 'string') {
      throw new FormEntryRepeatError(body.message, body.entry as FormEntryRepeatError['entry']);
    }
  }
  return okJson(r, 'submit form response');
}

// ── Form entries (design 2026-11-22-form-entries) ──────────────────────────────
export type FormEntryStatus = 'active' | 'incomplete' | 'entered-in-error';
/** One saved submission of a form, as apps/server/src/form-entry-routes.ts sends it. */
export interface FormEntry {
  id: string; formId: string;
  facilityId: string | null; facilityCode: string | null; facilityName: string | null;
  entryKey: string | null; summary: { label: string; value: string | boolean }[];
  enteredBy: string; enteredByName: string; enteredAt: string;
  status: FormEntryStatus; statusBy: string | null; statusAt: string | null; statusReason: string | null;
  /** Who marked it in error, by name. Null when nobody did, or the user no longer exists. */
  statusByName: string | null;
}
/** An entry with every answer of its saved form copy. Null answers: the copy could not be read. */
export interface FormEntryDetail extends FormEntry {
  /** `parts` is present only when one part is a yes/no answer, which is true or false there. */
  answers: { fieldId: string; label: string; value: string; parts?: Array<string | boolean> }[] | null;
}
/** `system` and `code` are the coding the facility picker saves for this facility. */
export interface EntryFacility { id: string; system: string; code: string; name: string }
/** The site rules for the form screen. `locked`: the user's limit covers one facility, `facility`.
 *  `choices`: the facilities the limit covers, null for no limit. */
export interface FormEntryContext { facility: EntryFacility | null; locked: boolean; choices: EntryFacility[] | null }
export interface VoidEntryResult { entry: FormEntry; resaved: number; skipped: number; warning?: string }

export const listFormEntries = (
  formId: string,
  p: { status?: FormEntryStatus; enteredBy?: string; search?: string; limit: number; offset: number },
): Promise<{ entries: FormEntry[]; total: number }> => {
  const qs = new URLSearchParams({ limit: String(p.limit), offset: String(p.offset) });
  if (p.status) qs.set('status', p.status);
  if (p.enteredBy) qs.set('enteredBy', p.enteredBy);
  if (p.search) qs.set('search', p.search);
  return apiGet(`/api/forms/${encodeURIComponent(formId)}/entries?${qs}`, 'list form entries');
};
export const getFormEntry = (entryId: string): Promise<FormEntryDetail> =>
  apiGet(`/api/forms/entries/${encodeURIComponent(entryId)}`, 'get form entry');
export const getFormEntryContext = (formId: string): Promise<FormEntryContext> =>
  apiGet(`/api/forms/${encodeURIComponent(formId)}/entry-context`, 'get entry context');
/** The thrown error carries `status`: 409 means the entry was already marked. */
export async function voidFormEntry(entryId: string, reason: string): Promise<VoidEntryResult> {
  const r = await authFetch(`/api/forms/entries/${encodeURIComponent(entryId)}/void`, jbody({ reason }, 'POST'));
  if (!r.ok) throw await statusError(r, 'mark entry in error');
  return r.json() as Promise<VoidEntryResult>;
}

// ── Reference search (form reference pickers) ────────────────────────────────────
/** `testCode` is set on a catalog test's row: the Test code people read, while `code` stays its id. */
export interface CodingRow { system: string; code: string; display: string | null; testCode?: string }
export interface EntityRow { reference: string; display: string; secondary: string | null }
export type ReferenceSearchResponse =
  | { kind: 'coding'; rows: CodingRow[]; total: number }
  | { kind: 'entity'; rows: EntityRow[]; total: number };

export const referenceSearch = (
  formId: string, fieldId: string, p: { q: string; limit?: number; offset?: number },
): Promise<ReferenceSearchResponse> => {
  const qs = new URLSearchParams({ q: p.q, limit: String(p.limit ?? 20), offset: String(p.offset ?? 0) });
  return authFetch(
    `/api/forms/${encodeURIComponent(formId)}/fields/${encodeURIComponent(fieldId)}/reference-search?${qs}`,
  ).then((r) => okJson<ReferenceSearchResponse>(r, 'reference search'));
};

/** Builder-only: search against an unsaved field. Requires forms.edit. */
export const referenceSearchPreview = (
  field: unknown, p: { q: string; limit?: number },
): Promise<ReferenceSearchResponse> =>
  authFetch('/api/forms/reference-search/preview', jbody({ field, q: p.q, limit: p.limit ?? 20 }, 'POST'))
    .then((r) => okJson<ReferenceSearchResponse>(r, 'reference search preview'));

// ── Report designs (Report Designer) ─────────────────────────────────────────
export const listReportDesigns = (): Promise<ReportDesign[]> =>
  authFetch('/api/report-designs').then((r) => okJson<ReportDesign[]>(r, 'list report designs'));
export const getReportDesign = (id: string): Promise<ReportDesign> =>
  apiGet(`/api/report-designs/${encodeURIComponent(id)}`, 'get report design');
export const createReportDesign = (d: ReportDesign): Promise<ReportDesign> =>
  authFetch('/api/report-designs', jbody(d, 'POST')).then((r) => okJson<ReportDesign>(r, 'create report design'));
export const updateReportDesign = (id: string, d: ReportDesign): Promise<ReportDesign> =>
  authFetch(`/api/report-designs/${encodeURIComponent(id)}`, jbody(d, 'PUT')).then((r) => okJson<ReportDesign>(r, 'save report design'));
export const deleteReportDesign = (id: string): Promise<void> =>
  apiDelete(`/api/report-designs/${encodeURIComponent(id)}`, 'delete report design');
export const publishReportDesign = (id: string): Promise<ReportDesign> =>
  authFetch(`/api/report-designs/${encodeURIComponent(id)}/publish`, { method: 'POST' }).then((r) => okJson<ReportDesign>(r, 'publish report design'));
export interface ReportDesignVersion {
  version: number;
  name: string;
  publishedAt: string;
  publishedBy: string | null;
}
export const listReportDesignVersions = (id: string): Promise<ReportDesignVersion[]> =>
  apiGet(`/api/report-designs/${encodeURIComponent(id)}/versions`, 'list report design versions');
export const getReportDesignVersion = (id: string, version: number): Promise<ReportDesign> =>
  apiGet(`/api/report-designs/${encodeURIComponent(id)}/versions/${version}`, 'get report design version');
/** `lang` previews the design's translations for one language; omitted, it renders the authored
 *  text — see `resolveI18n` in @openldr/report-designer. */
export const previewReportDesign = (design: ReportDesign, lang?: string): Promise<Blob> =>
  authFetch(`/api/report-designs/preview${lang ? `?lang=${encodeURIComponent(lang)}` : ''}`, jbody(design, 'POST')).then((r) => {
    if (!r.ok) throw new Error(`preview failed: ${r.status}`);
    return r.blob();
  });

/** Render the (working) design via the preview endpoint and download it as a PDF file. */
export async function downloadReportDesignPdf(design: ReportDesign, lang?: string): Promise<void> {
  const blob = await previewReportDesign(design, lang);
  const safeName = (design.name || 'report-design').replace(/[^\w.-]+/g, '_');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ── Terminology admin types & client ─────────────────────────────────────────
export type PublisherRole = 'local' | 'standard' | 'external';
export interface Publisher { id: string; name: string; role: PublisherRole; icon: string | null; seeded: boolean; sortOrder: number }
export interface PublisherInput { name: string; role: PublisherRole; icon?: string | null }
export interface CodingSystem {
  id: string; systemCode: string; systemName: string; url: string | null;
  systemVersion: string | null; description: string | null; active: boolean;
  publisherId: string | null; seeded: boolean;
  /** Where the system came from (see `CodingSystemSource` in @openldr/db). */
  source: 'core' | 'ingest' | 'import' | 'pack' | 'register' | 'user';
  /** The pack (`id@version`) when `source` is 'pack'. */
  sourceRef: string | null;
}
export interface CodingSystemInput {
  systemCode: string; systemName: string; url?: string | null; systemVersion?: string | null;
  description?: string | null; active: boolean; publisherId?: string | null;
}

const jbody = (body: unknown, method: string) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
interface ApiErrorDetail { message: string; code?: string; correlationId?: string }

async function errorDetail(res: Response): Promise<ApiErrorDetail> {
  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    const body = await res.json().catch(() => null) as { error?: unknown; message?: unknown; code?: unknown; correlationId?: unknown } | null;
    const detail = body?.error ?? body?.message;
    const message = typeof detail === 'string' && detail.trim() ? detail.trim() : String(res.status);
    return {
      message,
      code: typeof body?.code === 'string' ? body.code : undefined,
      correlationId: typeof body?.correlationId === 'string' ? body.correlationId : undefined,
    };
  }
  const text = await res.text().catch(() => '');
  return { message: text.trim() || String(res.status) };
}

/** Format a failed API call into a single user-facing string: "<what> failed: <message> · <code> · <id>". */
export function formatApiError(what: string, detail: ApiErrorDetail): string {
  const parts = [detail.message];
  if (detail.code) parts.push(detail.code);
  if (detail.correlationId) parts.push(detail.correlationId);
  return `${what} failed: ${parts.join(' · ')}`;
}

async function okJson<T>(res: Response, what: string): Promise<T> {
  if (!res.ok) throw new Error(formatApiError(what, await errorDetail(res)));
  return res.json() as Promise<T>;
}
const apiGet = <T>(url: string, what: string): Promise<T> => authFetch(url).then((res) => okJson<T>(res, what));
async function apiDelete(url: string, what: string): Promise<void> {
  const res = await authFetch(url, { method: 'DELETE' });
  if (!res.ok && res.status !== 204) throw new Error(`${what} failed: ${res.status}`);
}

export const listPublishers = () => authFetch('/api/terminology/publishers').then((r) => okJson<Publisher[]>(r, 'list publishers'));
export const createPublisher = (i: PublisherInput) => authFetch('/api/terminology/publishers', jbody(i, 'POST')).then((r) => okJson<Publisher>(r, 'create publisher'));
export const updatePublisher = (id: string, i: PublisherInput) => authFetch(`/api/terminology/publishers/${id}`, jbody(i, 'PUT')).then((r) => okJson<Publisher>(r, 'update publisher'));
export async function deletePublisher(id: string): Promise<void> {
  const r = await authFetch(`/api/terminology/publishers/${id}`, { method: 'DELETE' });
  if (!r.ok && r.status !== 204) throw new Error(`delete publisher failed: ${r.status}`);
}
export const publisherDeletionImpact = (id: string) => authFetch(`/api/terminology/publishers/${id}/deletion-impact`).then((r) => okJson<{ systemCount: number; termCount: number }>(r, 'impact'));

export const listCodingSystems = (publisher?: string) => authFetch(`/api/terminology/systems${publisher ? `?publisher=${encodeURIComponent(publisher)}` : ''}`).then((r) => okJson<CodingSystem[]>(r, 'list systems'));
export const createCodingSystem = (i: CodingSystemInput) => authFetch('/api/terminology/systems', jbody(i, 'POST')).then((r) => okJson<CodingSystem>(r, 'create system'));
export const updateCodingSystem = (id: string, i: CodingSystemInput) => authFetch(`/api/terminology/systems/${id}`, jbody(i, 'PUT')).then((r) => okJson<CodingSystem>(r, 'update system'));
export async function deleteCodingSystem(id: string): Promise<void> {
  const r = await authFetch(`/api/terminology/systems/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!r.ok && r.status !== 204) {
    let msg = `delete system failed: ${r.status}`;
    try { const j = await r.json(); if (j?.error) msg = j.error; } catch { /* keep status fallback */ }
    throw new Error(msg);
  }
}
// `facilityCount` is non-zero only for a facility register (`coding_systems.kind`): the facilities
// whose permanent ids were hashed from this system's url. A register carries no terms and usually no
// concept-map elements, so without this the dialog reads "0 term(s) and 0 mapping(s)" over a delete
// the server now refuses.
/** What a coding-system delete would touch, and what would REFUSE it. `facilityCount`,
 *  `valueSetsIncludingIt` and `activeMappingsIntoIt` are the three the store raises a 409 on
 *  (packages/db/src/terminology-admin-store.ts), so the dialog reads them to state the refusal
 *  instead of asking the operator to confirm a request that cannot succeed. */
export const systemDeletionImpact = (id: string) => authFetch(`/api/terminology/systems/${id}/deletion-impact`).then((r) => okJson<{
  termCount: number; mappingCount: number; facilityCount: number;
  valueSetsIncludingIt: string[]; activeMappingsIntoIt: number;
}>(r, 'impact'));

// Value sets (SP3)
export interface ValueSetComposeConcept { code: string; display?: string }
export interface ValueSetComposeClause {
  system?: string; version?: string;
  concept?: ValueSetComposeConcept[];
  filter?: { property: string; op: string; value: string }[];
  valueSet?: string[];
}
export interface ValueSetCompose { include?: ValueSetComposeClause[]; exclude?: ValueSetComposeClause[] }
export interface ValueSet {
  id: string; url: string; version: string | null; name: string | null; title: string | null;
  status: string; experimental: boolean; description: string | null; compose: ValueSetCompose;
  immutable: boolean; category: string | null; publisherId: string | null;
}
export interface ValueSetCatalogImportResult {
  imported: number;
  skipped: number;
  valueSet: ValueSet | null;
}
export interface ValueSetSummary {
  id: string; url: string; name: string | null; title: string | null; version: string | null;
  status: string; immutable: boolean; publisherId: string | null; category: string | null;
  codeCount: number; primarySystem: string | null;
}
export interface ValueSetInput {
  url: string; version?: string | null; name?: string | null; title?: string | null;
  status: string; experimental?: boolean; description?: string | null; compose: ValueSetCompose;
  publisherId?: string | null; category?: string | null;
}
export interface ExpandedCode { system: string; code: string; display: string | null }

export const listValueSets = (publisherId?: string): Promise<ValueSetSummary[]> =>
  authFetch(`/api/terminology/valuesets${publisherId ? `?publisherId=${encodeURIComponent(publisherId)}` : ''}`).then((r) => okJson<ValueSetSummary[]>(r, 'list value sets'));
export const getValueSet = (id: string): Promise<ValueSet> => authFetch(`/api/terminology/valuesets/${id}`).then((r) => okJson<ValueSet>(r, 'get value set'));
export const saveValueSet = (input: ValueSetInput): Promise<ValueSet> => authFetch('/api/terminology/valuesets', jbody(input, 'POST')).then((r) => okJson<ValueSet>(r, 'save value set'));
export async function deleteValueSet(id: string): Promise<void> {
  const r = await authFetch(`/api/terminology/valuesets/${id}`, { method: 'DELETE' });
  if (!r.ok && r.status !== 204) throw new Error(`delete value set failed: ${r.status}`);
}
export const duplicateValueSet = (id: string): Promise<ValueSet> => authFetch(`/api/terminology/valuesets/${id}/duplicate`, jbody({}, 'POST')).then((r) => okJson<ValueSet>(r, 'duplicate value set'));
export const expandValueSet = (id: string, activeOnly = true): Promise<{ codes: ExpandedCode[]; total: number }> =>
  authFetch(`/api/terminology/valuesets/${id}/expand?activeOnly=${activeOnly}`).then((r) => okJson<{ codes: ExpandedCode[]; total: number }>(r, 'expand value set'));
export const importValueSet = (resource: unknown | Blob, publisherId?: string): Promise<ValueSet | ValueSetCatalogImportResult> => {
  const init = resource instanceof Blob
    ? {
      method: 'POST',
      headers: { 'content-type': 'name' in resource && typeof resource.name === 'string' && resource.name.endsWith('.gz') ? 'application/gzip' : 'application/fhir+json' },
      body: resource,
    }
    : jbody(resource, 'POST');
  const url = publisherId ? `/api/terminology/valuesets/import?publisherId=${encodeURIComponent(publisherId)}` : '/api/terminology/valuesets/import';
  return authFetch(url, init).then((r) => okJson<ValueSet | ValueSetCatalogImportResult>(r, 'import value set'));
};
export const valueSetExportUrl = (id: string): string => `/api/terminology/valuesets/${id}/export`;

/**
 * A ValueSet's stored codes, read through the export route. It reads `valueset_expansions` as they
 * are. `expandValueSet` must not be used for this: it recomputes the codes from CE's own terms and
 * overwrites the stored ones, which empties a FHIR catalog set whose system CE holds no terms for.
 */
export async function storedValueSetCodes(id: string): Promise<ExpandedCode[]> {
  const resource = await authFetch(valueSetExportUrl(id)).then((r) =>
    okJson<{ expansion?: { contains?: { system: string; code: string; display?: string }[] } }>(r, 'read value set codes'),
  );
  return (resource.expansion?.contains ?? []).map((c) => ({ system: c.system, code: c.code, display: c.display ?? null }));
}

/** The held ValueSet with this canonical URL, or null. */
export async function findValueSetByUrl(url: string): Promise<ValueSetSummary | null> {
  return (await listValueSets()).find((v) => v.url === url) ?? null;
}

export interface TerminologyIngestJobView {
  id: string; status: 'queued' | 'running' | 'ready' | 'failed' | 'interrupted';
  phase: string | null; processed: number; total: number | null; error: string | null;
  version: string | null; finishedAt: string | null;
  /** Each time a restart cut this upload, and how it came back. */
  interruptions?: JobInterruption[];
}

/** Stream a distribution zip to the server with upload progress. Uses XHR (fetch has no upload
 *  progress). Auth mirrors authFetch: bearer from getAccessToken(). */
export function uploadTerminologyDistribution(
  publisherId: string, systemType: string, file: File, acceptLicense: boolean, version: string | null,
  onProgress?: (fraction: number) => void,
): Promise<{ jobId: string }> {
  return new Promise((resolve, reject) => {
    const params = new URLSearchParams({ systemType, acceptLicense: String(acceptLicense) });
    if (version) params.set('version', version);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/terminology/publishers/${encodeURIComponent(publisherId)}/distribution?${params.toString()}`);
    xhr.setRequestHeader('content-type', 'application/octet-stream');
    const token = getAccessToken();
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try { resolve(JSON.parse(xhr.responseText)); } catch { resolve({ jobId: '' }); }
      } else {
        let msg = `upload failed (${xhr.status})`;
        try { const j = JSON.parse(xhr.responseText); if (j?.error) msg = j.error; } catch { /* ignore */ }
        reject(new Error(msg));
      }
    };
    xhr.onerror = () => reject(new Error('network error during upload'));
    xhr.send(file);
  });
}

export const getTerminologyIngestJob = (publisherId: string, systemType: string): Promise<TerminologyIngestJobView> =>
  authFetch(`/api/terminology/publishers/${encodeURIComponent(publisherId)}/distribution/job?systemType=${systemType}`)
    .then((r) => okJson<TerminologyIngestJobView>(r, 'get import job'));

/** Continue on an upload that stopped carrying on by itself after interruptions. */
export const continueTerminologyIngestJob = (id: string): Promise<void> =>
  authFetch(`/api/terminology/jobs/${encodeURIComponent(id)}/continue`, { method: 'POST' })
    .then((r) => okJson<unknown>(r, 'continue import job')).then(() => undefined);

export const purgeTerminologyDistribution = (publisherId: string, systemType: string): Promise<void> =>
  authFetch(`/api/terminology/publishers/${encodeURIComponent(publisherId)}/distribution?systemType=${systemType}`, { method: 'DELETE' }).then(() => undefined);

/** Rebuild an upload-managed coding system by re-ingesting its retained distribution zip from the
 *  blob store (concepts + ontology). Returns the queued job id; progress flows through the same
 *  job-status poll + bell as an upload. */
export const reingestTerminologyDistribution = (codingSystemId: string): Promise<{ jobId: string }> =>
  authFetch(`/api/terminology/systems/${encodeURIComponent(codingSystemId)}/distribution/reingest`, { method: 'POST' })
    .then((r) => okJson<{ jobId: string }>(r, 'rebuild distribution'));

// ── Terms + mappings (SP2) ───────────────────────────────────────────────────
export type TermStatus = 'ACTIVE' | 'DRAFT' | 'DEPRECATED' | 'DISABLED';
export type MapType = 'SAME-AS' | 'NARROWER-THAN' | 'BROADER-THAN' | 'RELATED-TO' | 'UNMAPPED-FROM';
export interface Term { system: string; code: string; display: string | null; status: string; shortName: string | null; class: string | null; unit: string | null; replacedBy: string | null; metadata: Record<string, unknown> | null; mappingCount: number }
export interface TermInput { code: string; display: string; status: TermStatus; shortName?: string | null; class?: string | null; unit?: string | null; replacedBy?: string | null; metadata?: Record<string, unknown> | null }
export interface TermMapping { id: string; fromSystem: string; fromCode: string; toSystem: string; toCode: string; toDisplay: string | null; mapType: MapType; relationship: string | null; owner: string | null; isActive: boolean }
export interface TermMappingInput { fromSystem: string; fromCode: string; toSystem: string; toCode: string; toDisplay: string | null; mapType: MapType; relationship?: string | null; owner?: string | null; isActive: boolean }

// `systemId` is a SINGLE path segment and may be either a coding-system id (`cs-url-LOINC`) or a
// canonical system URL (`http://loinc.org`) — the server resolves both. It MUST be percent-encoded:
// an unencoded URL injects extra `/` and the request can never match `/systems/:id/terms`, which is
// why binding a form field to LOINC 404'd with "search terms failed: Not Found".
// `status` may be one status or several. Several are sent as a REPEATED param
// (`?status=ACTIVE&status=DRAFT`), which Fastify 5's default query parser (`fast-querystring`)
// turns back into an array for the route's status filter. One status sends one `status=`,
// exactly as before.
export const searchTerms = (systemId: string, p: { q?: string; status?: string | string[]; limit?: number; offset?: number }) => {
  const qs = new URLSearchParams();
  if (p.q) qs.set('q', p.q);
  for (const s of Array.isArray(p.status) ? p.status : p.status ? [p.status] : []) qs.append('status', s);
  qs.set('limit', String(p.limit ?? 50));
  qs.set('offset', String(p.offset ?? 0));
  return authFetch(`/api/terminology/systems/${encodeURIComponent(systemId)}/terms?${qs}`).then((r) => okJson<{ rows: Term[]; total: number }>(r, 'search terms'));
};
export const createTerm = (systemId: string, i: TermInput) => authFetch(`/api/terminology/systems/${encodeURIComponent(systemId)}/terms`, jbody(i, 'POST')).then((r) => okJson<Term>(r, 'create term'));
export const updateTerm = (systemId: string, code: string, i: TermInput) => authFetch(`/api/terminology/systems/${encodeURIComponent(systemId)}/terms/${encodeURIComponent(code)}`, jbody(i, 'PUT')).then((r) => okJson<Term>(r, 'update term'));
/** Whether `system` holds `code` exactly (FHIR CodeSystem $lookup). False on 404; any other failure throws. */
export async function termExists(system: string, code: string): Promise<boolean> {
  const qs = new URLSearchParams({ system, code });
  const r = await authFetch(`/api/terminology/CodeSystem/$lookup?${qs}`);
  if (r.status === 404) return false;
  if (!r.ok) throw new Error(`look up term failed: ${r.status}`);
  return true;
}
export async function deleteTerm(systemId: string, code: string): Promise<void> {
  const r = await authFetch(`/api/terminology/systems/${encodeURIComponent(systemId)}/terms/${encodeURIComponent(code)}`, { method: 'DELETE' });
  if (!r.ok && r.status !== 204) throw new Error(`delete term failed: ${r.status}`);
}

/**
 * Suggested codes for a field's FHIR path (spec S7). `valueSetUrl` adds that set's stored codes;
 * `formId` leaves that form out of "Your forms".
 */
export function codeSuggestions(p: { fhirPath: string; valueSetUrl?: string | null; formId?: string | null }): Promise<CodeSuggestion[]> {
  const qs = new URLSearchParams({ fhirPath: p.fhirPath });
  if (p.valueSetUrl) qs.set('valueSetUrl', p.valueSetUrl);
  if (p.formId) qs.set('formId', p.formId);
  return apiGet<CodeSuggestion[]>(`/api/forms/code-suggestions?${qs}`, 'load suggested codes');
}

export type SuggestedCodeImport = { ok: true } | { ok: false; reason: 'unknown-system' | 'already-present' };

/**
 * Add a suggested code to the terminology. The route inserts only when the code is absent, and
 * tags the term so `undoSuggestedCode` can remove it and nothing else. Its two refusals come back
 * as values, because the panel explains each; any other failure throws.
 */
export async function importSuggestedCode(c: { system: string; code: string; display?: string | null }): Promise<SuggestedCodeImport> {
  const res = await authFetch('/api/forms/code-suggestions/import', jbody({ system: c.system, code: c.code, ...(c.display ? { display: c.display } : {}) }, 'POST'));
  if (res.status === 422) return { ok: false, reason: 'unknown-system' };
  if (res.status === 409) return { ok: false, reason: 'already-present' };
  await okJson<Term>(res, 'add suggested code');
  return { ok: true };
}

/** Take back a code `importSuggestedCode` added. The route refuses any other term. */
export async function undoSuggestedCode(c: { system: string; code: string }): Promise<void> {
  const res = await authFetch('/api/forms/code-suggestions/undo', jbody(c, 'POST'));
  if (!res.ok && res.status !== 204) throw new Error(formatApiError('undo suggested code', await errorDetail(res)));
}
export const importTerms = (systemId: string, source: string | Blob) => {
  const init = source instanceof Blob
    ? { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: source }
    : jbody({ text: source }, 'POST');
  return authFetch(`/api/terminology/systems/${encodeURIComponent(systemId)}/terms/import`, init).then((r) => okJson<{ imported: number }>(r, 'import terms'));
};
export const termsTemplateUrl = (systemId: string) => `/api/terminology/systems/${encodeURIComponent(systemId)}/terms/template.csv`;
export const downloadTermsTemplate = (systemId: string): Promise<void> =>
  downloadWithAuth(termsTemplateUrl(systemId), 'terms-template.csv', 'download template');
export const downloadValueSetExport = (id: string): Promise<void> =>
  downloadWithAuth(valueSetExportUrl(id), 'value-set.json', 'export value set');

export const listTermMappings = (system: string, code: string) =>
  authFetch(`/api/terminology/terms/${encodeURIComponent(system)}/${encodeURIComponent(code)}/mappings`).then((r) => okJson<{ outgoing: TermMapping[]; reverse: TermMapping[] }>(r, 'list mappings'));
export const createTermMapping = (system: string, code: string, i: Omit<TermMappingInput, 'fromSystem' | 'fromCode'>) =>
  authFetch(`/api/terminology/terms/${encodeURIComponent(system)}/${encodeURIComponent(code)}/mappings`, jbody(i, 'POST')).then((r) => okJson<{ mapping: TermMapping; draftCreated: boolean }>(r, 'create mapping'));
export const updateTermMapping = (id: string, i: TermMappingInput) => authFetch(`/api/terminology/mappings/${id}`, jbody(i, 'PUT')).then((r) => okJson<TermMapping>(r, 'update mapping'));
export async function deleteTermMapping(id: string): Promise<void> {
  const r = await authFetch(`/api/terminology/mappings/${id}`, { method: 'DELETE' });
  if (!r.ok && r.status !== 204) throw new Error(`delete mapping failed: ${r.status}`);
}

// Ontology browser (SP4)
export type OntologyType = 'loinc' | 'snomed' | 'rxnorm';
export interface OntologyNode {
  code: string;
  display: string;
  kind: string;
  extra: Record<string, unknown> | null;
  childCount: number;
  group: string | null;
}
export interface OntologyBreadcrumb {
  code: string;
  display: string;
}
export interface OntologyDistribution {
  codingSystemId: string;
  ontologyType: OntologyType;
  sourcePath: string;
  indexStatus: string;
  indexError: string | null;
  nodeCount: number | null;
  edgeCount: number | null;
  builtAt: string | null;
  updatedAt: string;
  stale?: boolean;
}
export interface OntologyBuildProgress {
  codingSystemId: string;
  phase: string;
  processed: number;
  total: number | null;
}
export interface PanelMember {
  panelLoinc: string;
  memberLoinc: string;
  memberName: string;
  displayName: string;
  sequence: number;
  required: boolean;
}
export interface AnswerOption {
  value: string;
  label: string;
}
export interface SpecimenCode {
  snomedCode: string;
  equivalence: string;
}

export const listOntologyDistributions = (): Promise<OntologyDistribution[]> =>
  apiGet('/api/terminology/ontology/distributions', 'list ontology distributions');
export const getOntologyDistribution = (id: string): Promise<(OntologyDistribution & { stale: boolean }) | null> =>
  apiGet(`/api/terminology/ontology/distributions/${id}`, 'get ontology distribution');
export const unlinkOntologyDistribution = (id: string): Promise<void> =>
  apiDelete(`/api/terminology/ontology/distributions/${id}`, 'unlink ontology distribution');
export const ontologyRoots = (id: string): Promise<OntologyNode[]> =>
  apiGet(`/api/terminology/ontology/${id}/roots`, 'ontology roots');
export const ontologyChildren = (id: string, parent: string): Promise<OntologyNode[]> =>
  apiGet(`/api/terminology/ontology/${id}/children?parent=${encodeURIComponent(parent)}`, 'ontology children');
export const ontologyNodeDetail = (id: string, code: string): Promise<OntologyNode | null> =>
  apiGet(`/api/terminology/ontology/${id}/node?code=${encodeURIComponent(code)}`, 'ontology node');
export const ontologySearch = (id: string, query: string): Promise<OntologyNode[]> =>
  apiGet(`/api/terminology/ontology/${id}/search?q=${encodeURIComponent(query)}`, 'ontology search');
export const ontologyPath = (id: string, code: string): Promise<OntologyBreadcrumb[]> =>
  apiGet(`/api/terminology/ontology/${id}/path?code=${encodeURIComponent(code)}`, 'ontology path');

// ── Test catalog (test catalog S1 and S2) ──────────────────────────────────────
// These types mirror @openldr/bootstrap's test-catalog.ts. The routes are apps/server/src/test-catalog-routes.ts.
export interface CatalogSpecimenCoding { system: string; code: string }
/** Must equal TEST_CATALOG_SYSTEM and TEST_CODE_SYSTEM in @openldr/bootstrap. A test's own codes, which
 *  can never be one of its additional codings. */
export const TEST_CATALOG_SYSTEM = 'urn:openldr:codesystem:test-catalog';
export const TEST_CODE_SYSTEM = 'urn:openldr:codesystem:test-catalog:test-code';
/** Must equal LOINC_SYSTEM in @openldr/terminology. A test's one LOINC code is its LOINC field, never a coding. */
export const LOINC_SYSTEM_URL = 'http://loinc.org';
/** What an additional coding is for (plan B, call 10). Must equal CODING_PURPOSES in @openldr/bootstrap. */
export const CATALOG_CODING_PURPOSES = ['ADDITIONAL', 'INDICATION', 'PROCEDURE', 'CATEGORY'] as const;
export type CatalogCodingPurpose = (typeof CATALOG_CODING_PURPOSES)[number];
/** A code from another loaded system that also names a test. */
export interface CatalogTestCoding {
  system: string;
  code: string;
  display: string | null;
  purpose: CatalogCodingPurpose;
  note: string | null;
}
export interface CatalogTest {
  /** The internal id. It never changes. */
  code: string;
  /** The national code people use. It can change. */
  testCode: string;
  display: string;
  shortName: string | null;
  category: string | null;
  specimenTypes: CatalogSpecimenCoding[];
  /** Bench result entry: the parameters this test yields. */
  resultParams: CatalogTestResultParam[];
  loinc: string | null;
  /** Codes from other loaded systems that also name this test. */
  codings: CatalogTestCoding[];
  /** false when the test is retired. */
  active: boolean;
  /** Hours from receipt to release the lab aims for, or null. */
  expectedTatHours: number | null;
  /** Hours after which the test is overdue, or null. */
  criticalTatHours: number | null;
  /** Whether a result needs a second person to verify it. True when not set. */
  requiresVerification: boolean;
  /** This install's own settings. specimenTypes null means "use the catalog's list". */
  lab: { enabled: boolean; specimenTypes: CatalogSpecimenCoding[] | null; localDisplay: string | null };
}
export interface TestCatalogListResult { rows: CatalogTest[]; total: number; ownedHere: boolean }
export interface TestCatalogListParams {
  q?: string;
  category?: string;
  loinc?: 'linked' | 'none';
  enabled?: 'on' | 'off';
  status?: 'active' | 'retired' | 'all';
  limit?: number;
  offset?: number;
}
export interface CatalogTestInput {
  /** Required on create. Left out of an update, the stored one stays. */
  testCode?: string | null;
  display: string;
  shortName?: string | null;
  category?: string | null;
  specimenTypes?: CatalogSpecimenCoding[];
  /** Left out keeps what is stored. An empty list clears it. */
  resultParams?: CatalogTestResultParam[];
  loinc?: string | null;
  /** Left out keeps what is stored. An empty list clears it. */
  codings?: CatalogTestCoding[];
  active?: boolean;
  /** Left out keeps what is stored. null clears it. */
  expectedTatHours?: number | null;
  criticalTatHours?: number | null;
  requiresVerification?: boolean;
}
export interface CatalogLabSettingsInput {
  enabled: boolean;
  specimenTypes: CatalogSpecimenCoding[] | null;
  localDisplay: string | null;
}
export interface TestCatalogOptions {
  categories: { code: string; display: string | null }[];
  specimenTypes: { system: string; code: string; display: string | null }[];
  /** The result parameters a test may name (bench result entry). */
  resultParams: { system: string; code: string; display: string | null; units?: string | null }[];
  /** The loaded LOINC code system, or null when LOINC is not loaded here. */
  loinc: { systemId: string; system: string } | null;
  /** The UCUM code system a range's unit is picked from, or null when this install has none. */
  ucum?: { systemId: string; system: string } | null;
  /** The sexes a range may name, with labels by language, so the studio names no code. */
  sexes: CatalogSexOption[];
  /** The countries a range may name. Here so a catalog editor needs no reports.view to read them. */
  countries?: { code: string; display: string | null }[];
}

export function listTestCatalog(p: TestCatalogListParams = {}): Promise<TestCatalogListResult> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== '') qs.set(k, String(v));
  const s = qs.toString();
  return apiGet<TestCatalogListResult>(`/api/test-catalog${s ? `?${s}` : ''}`, 'list tests');
}
export const getTestCatalogOptions = (): Promise<TestCatalogOptions> =>
  apiGet<TestCatalogOptions>('/api/test-catalog/options', 'load test catalog choices');
const catalogTestPath = (code: string, rest = ''): string => `/api/test-catalog/${encodeURIComponent(code)}${rest}`;
export const createCatalogTest = (i: CatalogTestInput): Promise<CatalogTest> =>
  authFetch('/api/test-catalog', jbody(i, 'POST')).then((r) => okJson<CatalogTest>(r, 'add test'));
export const updateCatalogTest = (code: string, i: CatalogTestInput): Promise<CatalogTest> =>
  authFetch(catalogTestPath(code), jbody(i, 'PUT')).then((r) => okJson<CatalogTest>(r, 'save test'));
export const setCatalogLabSettings = (code: string, i: CatalogLabSettingsInput): Promise<CatalogTest> =>
  authFetch(catalogTestPath(code, '/lab'), jbody(i, 'PUT')).then((r) => okJson<CatalogTest>(r, 'save lab settings'));
export const setCatalogTestEnabled = (code: string, enabled: boolean): Promise<CatalogTest> =>
  authFetch(catalogTestPath(code, '/enabled'), jbody({ enabled }, 'PUT')).then((r) => okJson<CatalogTest>(r, 'switch test'));
export const setCatalogTestActive = (code: string, active: boolean): Promise<CatalogTest> =>
  authFetch(catalogTestPath(code, '/active'), jbody({ active }, 'PUT'))
    .then((r) => okJson<CatalogTest>(r, active ? 'restore test' : 'retire test'));

// ── Test catalog import and export (test catalog S3) ──────────────────────────
// Mirrors of @openldr/bootstrap's test-catalog-import.ts and test-catalog.ts import types.
export type CatalogImportField =
  | 'id' | 'code' | 'name' | 'shortName' | 'loinc' | 'category' | 'specimenTypes'
  | 'expectedTatHours' | 'criticalTatHours' | 'requiresVerification' | 'codings';
/** Which file column feeds each field, by header text. A field left out is not changed on existing tests. */
export type CatalogColumnMap = Partial<Record<CatalogImportField, string>>;
export type CatalogCategoryAnswer =
  | { text: string; kind: 'existing'; code: string }
  | { text: string; kind: 'new'; code: string; display: string };
export interface CatalogSpecimenAnswer { text: string; system: string; code: string }
export interface CatalogValueMap { categories: CatalogCategoryAnswer[]; specimens: CatalogSpecimenAnswer[] }
export interface CatalogImportFile {
  headers: string[];
  rows: string[][];
  sheetName: string | null;
  sheetCount: number;
  suggested: CatalogColumnMap;
}
export interface CatalogImportInput {
  table: { headers: string[]; rows: string[][] };
  columnMap: CatalogColumnMap;
  valueMap?: CatalogValueMap;
}
export interface CatalogImportReport {
  counts: { new: number; changed: number; unchanged: number; refused: number };
  refused: { line: number; code: string | null; reason: string }[];
  /** Rows written with a note, such as an id from another install that names no test here. */
  notes: { line: number; code: string | null; note: string }[];
  unmatched: { categories: { text: string; rows: number }[]; specimens: { text: string; rows: number }[] };
  categoriesToAdd: { code: string; display: string }[];
  loincChecked: boolean;
}

/** The server needs the format said, and the file name is where the studio can read it. */
export function catalogImportFormat(name: string): 'csv' | 'xlsx' | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.xlsx')) return 'xlsx';
  return null;
}
export const readTestCatalogFile = (file: File, format: 'csv' | 'xlsx'): Promise<CatalogImportFile> =>
  authFetch(`/api/test-catalog/import/read?format=${format}`, {
    method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file,
  }).then((r) => okJson<CatalogImportFile>(r, 'read file'));
export const previewTestCatalogImport = (i: CatalogImportInput): Promise<CatalogImportReport> =>
  authFetch('/api/test-catalog/import/preview', jbody(i, 'POST')).then((r) => okJson<CatalogImportReport>(r, 'check import'));
export const applyTestCatalogImport = (i: CatalogImportInput): Promise<CatalogImportReport> =>
  authFetch('/api/test-catalog/import/apply', jbody(i, 'POST')).then((r) => okJson<CatalogImportReport>(r, 'import tests'));
/** Fetched with the token, then saved through a link, as exportFormBundle does. */
export async function downloadTestCatalogCsv(): Promise<void> {
  const r = await authFetch('/api/test-catalog/export', { method: 'GET' });
  if (!r.ok) throw new Error(formatApiError('export tests', await errorDetail(r)));
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement('a');
  a.href = url; a.download = 'test-catalog.csv';
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

// Mirrors of @openldr/bootstrap's test-mapping.ts. The routes are apps/server/src/test-mapping-routes.ts.
export type MapLevel = 'test' | 'result';
export type ObservedStatus = 'unmapped' | 'mapped' | 'ambiguous';
export interface ObservedTestCode {
  system: string; code: string; description: string | null; requests: number; lastSeen: string | null;
  /** `catalog.code` is the id a mapping stores. `testCode` is a catalog test's Test code; a result field has none. */
  status: ObservedStatus; catalog: { code: string; testCode?: string; name: string | null; loinc: string | null } | null; centralManaged: boolean;
}
export interface ObservedTestCodesResult { rows: ObservedTestCode[]; total: number; warehouse: { stale: boolean; error: string | null } }
/** `code` is the id a mapping stores. `testCode` is a catalog test's Test code; a result field has none. */
export interface MappingTarget { code: string; testCode?: string; name: string | null; loinc: string | null; retired: boolean }
export interface LevelPublishSummary {
  mapped: number;
  ambiguous: Array<{ system: string; code: string; catalogCodes: string[] }>;
  targetMissing: Array<{ system: string; code: string; catalogCode: string }>;
}
export type RebuildOutcome =
  | { ok: true; result: LevelPublishSummary & { results: LevelPublishSummary; selfRows: number; written: number } }
  | { ok: false; error: string };
export interface TestMappingChange { system: string; code: string; before: string | null; after: string | null; rebuild: RebuildOutcome }
export interface MappingImportReport {
  counts: { new: number; changed: number; unchanged: number; refused: number };
  refused: Array<{ line: number; system: string; code: string; reason: string }>;
  rebuild: RebuildOutcome | null;
}
/** What ImportMappingsSheet shows. Test mapping and result field imports both fit it. */
export interface ImportReportLike {
  counts: MappingImportReport['counts'];
  refused: Array<{ line: number; code: string; reason: string }>;
  rebuild?: RebuildOutcome | null;
}
export interface MatchPlan { system: string; matches: Array<{ code: string; display: string | null; results: number }> }

export function listObservedTestCodes(p: { level?: MapLevel; status?: ObservedStatus | 'all'; q?: string; limit: number; offset: number }): Promise<ObservedTestCodesResult> {
  const s = new URLSearchParams();
  if (p.level) s.set('level', p.level);
  if (p.status && p.status !== 'all') s.set('status', p.status);
  if (p.q) s.set('q', p.q);
  s.set('limit', String(p.limit));
  s.set('offset', String(p.offset));
  return apiGet<ObservedTestCodesResult>(`/api/test-catalog/mappings/observed?${s}`, 'list lab codes');
}
export const getMappingTargets = (level: MapLevel = 'test'): Promise<MappingTarget[]> =>
  apiGet<{ targets: MappingTarget[] }>(`/api/test-catalog/mappings/targets?level=${level}`, 'load mapping targets').then((r) => r.targets);
export const setTestMapping = (system: string, code: string, catalogCode: string, level: MapLevel = 'test'): Promise<TestMappingChange> =>
  authFetch('/api/test-catalog/mappings', jbody({ system, code, catalogCode, level }, 'PUT')).then((r) => okJson<TestMappingChange>(r, 'map code'));
export const clearTestMapping = (system: string, code: string, level: MapLevel = 'test'): Promise<TestMappingChange> =>
  authFetch('/api/test-catalog/mappings/clear', jbody({ system, code, level }, 'POST')).then((r) => okJson<TestMappingChange>(r, 'clear mapping'));
const uploadCsv = <T,>(url: string, file: File, what: string): Promise<T> =>
  authFetch(url, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file }).then((r) => okJson<T>(r, what));
export const previewTestMappingImport = (file: File, level: MapLevel = 'test'): Promise<MappingImportReport> =>
  uploadCsv(`/api/test-catalog/mappings/import/preview?level=${level}`, file, 'check mappings file');
export const applyTestMappingImport = (file: File, level: MapLevel = 'test'): Promise<MappingImportReport> =>
  uploadCsv(`/api/test-catalog/mappings/import/apply?level=${level}`, file, 'import mappings');
export const rebuildTestMap = (): Promise<RebuildOutcome> =>
  authFetch('/api/test-catalog/mappings/rebuild', { method: 'POST' }).then((r) => okJson<RebuildOutcome>(r, 'rebuild warehouse copy'));
/** Fetched with the token, then saved through a link, exactly as downloadTestCatalogCsv does. */
async function downloadCsv(url: string, filename: string, what: string): Promise<void> {
  const r = await authFetch(url, { method: 'GET' });
  if (!r.ok) throw new Error(formatApiError(what, await errorDetail(r)));
  const href = URL.createObjectURL(await r.blob());
  const a = document.createElement('a');
  a.href = href; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(href);
}
export const downloadTestMappingsCsv = (level: MapLevel = 'test'): Promise<void> =>
  downloadCsv(`/api/test-catalog/mappings/export?level=${level}`, `${level}-mappings.csv`, 'export mappings');
export const getObservedSystems = (level: MapLevel): Promise<string[]> =>
  apiGet<{ systems: string[] }>(`/api/test-catalog/mappings/systems?level=${level}`, 'list lab systems').then((r) => r.systems);
export const previewMatchCodes = (system: string): Promise<MatchPlan> =>
  apiGet<MatchPlan>(`/api/test-catalog/mappings/match?system=${encodeURIComponent(system)}`, 'check matching codes');
export const applyMatchCodes = (system: string): Promise<MatchPlan & { rebuild: RebuildOutcome }> =>
  authFetch('/api/test-catalog/mappings/match', jbody({ system }, 'POST')).then((r) => okJson<MatchPlan & { rebuild: RebuildOutcome }>(r, 'map matching codes'));
// Mirrors of @openldr/bootstrap's result-fields.ts. The routes are apps/server/src/result-fields-routes.ts.
export interface ResultField { code: string; display: string | null; role: string | null; units: string | null; loinc: string | null }
export interface ResultFieldList { rows: ResultField[]; total: number; ownedHere: boolean; loaded: boolean }
export interface ResultFieldLinkChange { code: string; before: string | null; after: string | null }

export function listResultFields(p: { q?: string; loinc?: 'linked' | 'none' | 'all'; role?: string; limit: number; offset: number }): Promise<ResultFieldList> {
  const s = new URLSearchParams();
  if (p.q) s.set('q', p.q);
  if (p.loinc && p.loinc !== 'all') s.set('loinc', p.loinc);
  if (p.role) s.set('role', p.role);
  s.set('limit', String(p.limit));
  s.set('offset', String(p.offset));
  return apiGet<ResultFieldList>(`/api/test-catalog/result-fields?${s}`, 'list result fields');
}
const resultFieldLoincUrl = (code: string) => `/api/test-catalog/result-fields/${encodeURIComponent(code)}/loinc`;
export const linkResultField = (code: string, loinc: string): Promise<ResultFieldLinkChange> =>
  authFetch(resultFieldLoincUrl(code), jbody({ loinc }, 'PUT')).then((r) => okJson<ResultFieldLinkChange>(r, 'link LOINC'));
export const unlinkResultField = (code: string): Promise<ResultFieldLinkChange> =>
  authFetch(resultFieldLoincUrl(code), { method: 'DELETE' }).then((r) => okJson<ResultFieldLinkChange>(r, 'clear LOINC link'));
/** A field added by hand (POST /api/test-catalog/result-fields), with the dictionary's system. */
export interface CreatedResultField extends ResultField { system: string }
export const createResultField = (i: { code?: string | null; display: string; units?: string | null }): Promise<CreatedResultField> =>
  authFetch('/api/test-catalog/result-fields', jbody(i, 'POST')).then((r) => okJson<CreatedResultField>(r, 'add result field'));
// Mirrors of @openldr/bootstrap's loinc-hints.ts (test catalog hints spec, calls 4 to 7).
export interface LoincSpecimenHint {
  /** Null on a match by name. */
  snomed: string | null; display: string | null;
  /** Null on a match by name. */
  equivalence: string | null;
  specimenType: { system: string; code: string; display: string | null } | null;
  /** true only when this is the one exact match, so the sheet may tick it by itself. */
  tick: boolean;
  /** LOINC's SNOMED link, or LOINC's SYSTEM part against the specimen type's name. */
  via: 'snomed' | 'system-name';
}
/** The result field a LOINC code becomes on a test. */
export interface LoincFieldPlan {
  loinc: string;
  /** The dictionary field that already stands for the code (CHOL for 2093-3), else the LOINC code. */
  code: string;
  /** LOINC's COMPONENT, else the long name, else the panel member name. */
  display: string;
  resultType: CatalogTestResultParam['resultType'];
  /** Numeric only. */
  unit: string | null;
  /** Coded only. */
  valueSetUrl: string | null;
  /** True when `code` is already a dictionary field. False means Save makes it. */
  exists: boolean;
}
export interface LoincPanelMemberHint {
  code: string; display: string; required: boolean;
  field: LoincFieldPlan | null;
  /** Why `field` is null: the field standing for the code has another role or is retired. */
  fieldProblem: string | null;
}
export interface LoincHints {
  code: string; display: string | null;
  /** LOINC's SHORTNAME. */
  shortName: string | null;
  /** LOINC's COMPONENT. */
  component: string | null;
  /** LOINC's SYSTEM part, such as "Ser/Plas". */
  systemPart: string | null;
  class: string | null;
  categorySuggestion: { code: string; display: string | null } | null;
  unit: string | null; resultType: CatalogTestResultParam['resultType'];
  specimens: LoincSpecimenHint[];
  answers: Array<{ code: string; display: string }>;
  panelMembers: LoincPanelMemberHint[];
  /** Null for a panel, or when the existing field is unusable. */
  field: LoincFieldPlan | null;
  /** Why `field` is null on a code that is not a panel. */
  fieldProblem: string | null;
}
export interface ResultFieldsFromLoincAnswer {
  params: CatalogTestResultParam[]; created: string[]; reused: string[]; valueSetsCreated: string[];
}
/** null when LOINC or its ontology is not loaded here, so the sheet offers no hints. */
export const getLoincHints = (code: string): Promise<LoincHints | null> =>
  apiGet<LoincHints | null>(`/api/test-catalog/loinc-hints/${encodeURIComponent(code)}`, 'read LOINC hints');
/** `names` names a code missing from the loaded LOINC. */
export const resultFieldsFromLoinc = (codes: string[], panel = false, names?: Record<string, string>): Promise<ResultFieldsFromLoincAnswer> =>
  authFetch('/api/test-catalog/result-fields/from-loinc', jbody({ codes, panel, ...(names ? { names } : {}) }, 'POST'))
    .then((r) => okJson<ResultFieldsFromLoincAnswer>(r, 'add result fields from LOINC'));
export const downloadResultFieldsCsv = (): Promise<void> =>
  downloadCsv('/api/test-catalog/result-fields/export', 'result-fields.csv', 'export result fields');
export const previewResultFieldsImport = (file: File): Promise<ImportReportLike> =>
  uploadCsv('/api/test-catalog/result-fields/import/preview', file, 'check result fields file');
export const applyResultFieldsImport = (file: File): Promise<ImportReportLike> =>
  uploadCsv('/api/test-catalog/result-fields/import/apply', file, 'import result fields');
/** The specimens at least one of these tests accepts, by this lab's lists (test catalog S4). The server
 *  ignores codings that are not catalog tests, so an empty list means the picker does not narrow. */
export const catalogSpecimensFor = (
  tests: { system: string; code: string }[],
): Promise<{ system: string; code: string; display: string | null }[]> =>
  authFetch('/api/test-catalog/specimens', jbody({ tests }, 'POST'))
    .then((r) => okJson<{ specimens: { system: string; code: string; display: string | null }[] }>(r, 'narrow specimens'))
    .then((b) => b.specimens);

export type CatalogAgeUnit = 'd' | 'mo' | 'y';
export interface CatalogResultBand {
  name: string | null; low: number | null; high: number | null; unit: string | null; sex: string | null; ageLow: number | null; ageHigh: number | null;
  /** The unit of ageLow and ageHigh: days, months or years. Absent means years. */
  ageUnit?: CatalogAgeUnit;
  /** Absent when the band sets none. The editor sends null for a limit it cleared, which the server drops. */
  criticalLow?: number | null; criticalHigh?: number | null;
  /** Absent means any. A band that sets one fits as unknown, since CE holds no pregnancy status. */
  pregnancy?: CatalogBandPregnancy;
  /** ISO 3166-1 alpha-3. A band of another country than the lab's does not fit. */
  country?: string;
  /** YYYY-MM-DD. A result dated outside them does not fit. */
  validFrom?: string; validTo?: string;
  /** Labels only. */
  source?: CatalogBandSource; scope?: CatalogBandScope;
}
export type CatalogBandPregnancy = 'pregnant' | 'not-pregnant';
export type CatalogBandSource = 'WHO' | 'CLSI' | 'EUCAST' | 'national' | 'facility';
export type CatalogBandScope = 'global' | 'national' | 'facility';
export type CatalogResultType = 'numeric' | 'coded' | 'text' | 'boolean' | 'date' | 'multicoded';
export type CatalogDateLimit = 'any' | 'past' | 'future';
/** A field's settings, each absent when not set. Entry limits, not ranges. */
export interface CatalogFieldSettings {
  /** Absent means true. */
  required?: boolean;
  /** Numeric only. */
  min?: number | null; max?: number | null; decimals?: number | null;
  /** Text only. */
  minLength?: number | null; maxLength?: number | null;
  /** Date only. Absent means any. */
  dateLimit?: CatalogDateLimit;
}
export interface CatalogSexOption { code: string; labels: Record<string, string> }
/** Whether a range fits the patient on the order. Unknown means the record lacks the sex or age it names. */
export type CatalogBandFit = 'yes' | 'no' | 'unknown';
export interface CatalogResultParam extends CatalogFieldSettings {
  system: string; code: string; resultType: CatalogResultType; valueSetUrl: string | null;
  bands: CatalogResultBand[]; unit: string | null; display: string | null; band: CatalogResultBand | null;
  /** For each band, by index. */
  fits: CatalogBandFit[];
}
/** `test.code` is the id the order keys on. `testCode` is the Test code people read, absent for an id with no test. */
export interface CatalogTestParams { test: { system: string; code: string; testCode?: string }; params: CatalogResultParam[] }
/** What a test STORES for one parameter. The route's CatalogResultParam adds the unit, display and
 *  matched band, which are read from the dictionary and never stored on the test. */
export interface CatalogTestResultParam extends CatalogFieldSettings {
  system: string; code: string; resultType: CatalogResultType; valueSetUrl: string | null;
  bands: CatalogResultBand[];
}
export interface CatalogRejectReason { system: string; code: string; display: string | null }
export interface CatalogResultParamsAnswer {
  tests: CatalogTestParams[];
  rejectReasons: { order: CatalogRejectReason[]; test: CatalogRejectReason[] };
  sexes: CatalogSexOption[];
}

/** The result parameters each chosen test needs, with the reference band that fits this patient, and
 *  the rejection reasons for both levels. The server reads the patient and expands the reasons, so no
 *  birth date and no value set url ever live in the browser (bench result entry). */
export const catalogResultParams = (
  tests: { system: string; code: string }[],
  patient: { reference: string } | null,
): Promise<CatalogResultParamsAnswer> =>
  authFetch('/api/test-catalog/result-params', jbody({ tests, ...(patient ? { patient } : {}) }, 'POST'))
    .then((r) => okJson<CatalogResultParamsAnswer>(r, 'read result parameters'));

/** `code` is the id an order stores. `testCode` is the Test code people read. */
export interface BrowseTest { code: string; testCode: string; display: string; category: string | null; enabled: boolean }
/** `system` is the catalog's coding system, sent by the server so the studio never names it. */
export interface BrowseTestsAnswer { rows: BrowseTest[]; total: number; system: string }

/** The catalog as a Lab order browses it: what a test is, and whether this lab runs it. Only the
 *  filters that are set are sent, as listTestCatalog does. */
export const browseTestCatalog = (
  p: { q?: string; category?: string; limit?: number; offset?: number },
): Promise<BrowseTestsAnswer> => {
  const qs = new URLSearchParams();
  if (p.q) qs.set('q', p.q);
  if (p.category) qs.set('category', p.category);
  if (p.limit !== undefined) qs.set('limit', String(p.limit));
  if (p.offset !== undefined) qs.set('offset', String(p.offset));
  const query = qs.toString();
  return authFetch(`/api/test-catalog/browse${query ? `?${query}` : ''}`)
    .then((r) => okJson<BrowseTestsAnswer>(r, 'browse tests'));
};

export interface BrowseCategory { code: string; display: string | null }

/** Every category in the catalog, for the browse sheet's filter. Read once when the sheet opens. */
export const browseTestCategories = (): Promise<BrowseCategory[]> =>
  authFetch('/api/test-catalog/browse/categories')
    .then((r) => okJson<{ categories: BrowseCategory[] }>(r, 'read test categories'))
    .then((answer) => answer.categories);

/** Expand a ValueSet by url, through the FHIR operation. The url always comes from the server, never
 *  from a literal in the studio. */
export const expandValueSetByUrl = (url: string): Promise<CatalogRejectReason[]> =>
  authFetch(`/api/terminology/ValueSet/$expand?url=${encodeURIComponent(url)}&count=500`)
    .then((r) => okJson<{ expansion?: { contains?: { system?: string; code?: string; display?: string }[] } }>(r, 'expand value set'))
    .then((vs) => (vs.expansion?.contains ?? []).map((c) => ({ system: c.system ?? '', code: c.code ?? '', display: c.display ?? null })));

// ── Marketplace (SP-4) ─────────────────────────────────────────────────────────
export interface AvailableArtifact {
  ref: string;
  id: string;
  version: string;
  type: string;
  publisher: { id: string; name: string } | null;
  capabilities?: unknown[];
  compatibility?: { ceVersion: string };
  /** Browse list: false when this CE cannot run the bundle. Absent when the list does not know. */
  compatible?: boolean;
  valid?: boolean;
  /** When valid === false, the specific check that failed (so the UI shows the real cause). */
  invalidReason?: 'fingerprint-mismatch' | 'payload-hash-mismatch' | 'ui-hash-mismatch' | 'bad-signature';
  description?: string;
  license?: string;
  summary?: string;
  signatureFingerprint?: string;
  versions?: { version: string; ref: string }[];
  registryName?: string;
}
export interface ArtifactPayloadMeta {
  kind: string;
  entrypoint?: string;
  wasmSha256?: string;
  wasi?: boolean;
  limits?: { memoryMb: number; timeoutMs: number };
  /** content-pack variant: the signed step list. */
  packSha256?: string;
  steps?: PackStep[];
  /** Not signed and not in the manifest. The studio copies it here from the detail's `roles`, so the
   *  install prompt can list each role's capabilities. */
  roles?: PackRole[];
  /** Copied the same way from the detail's `layouts`, so a layout line can name its pages. */
  layouts?: PackLayout[];
  [k: string]: unknown;
}
export interface PackStep { kind: string; label: string; count: number }
/** A content pack's role step, read from its pack.json by the available detail route. */
export interface PackRole { slug: string; name: string; capabilities: string[] }
/** A content pack's layout step, read from its pack.json by the available detail route. `roles`
 *  holds the slugs of the roles it is the default for. */
export interface PackLayout { key: string; name: string; pages: string[]; roles: string[] }
export interface AvailableArtifactDetail extends AvailableArtifact {
  compatible: boolean;
  ceVersion: string;
  readme?: string;
  payload: ArtifactPayloadMeta;
  /** content-pack only: each role step with its capability keys. */
  roles?: PackRole[];
  /** content-pack only: each layout step with its pages and role slugs. Absent from an older server. */
  layouts?: PackLayout[];
}
export interface InstalledArtifact {
  id: string;
  version: string;
  active: boolean;
  enabled: boolean;
  approvedBy: string | null;
  type: string;
  publisher: unknown;
  description?: string | null;
  license?: string | null;
  payload?: ArtifactPayloadMeta | null;
  capabilities: unknown[];
  legacy: boolean;
  drifted?: boolean;
  targetFormId?: string;
  /** content-pack rows only. */
  status?: 'installed' | 'failed';
  failedStep?: number | null;
  error?: string | null;
}

export const listInstalledArtifacts = (): Promise<InstalledArtifact[]> =>
  apiGet('/api/marketplace/installed', 'list installed artifacts');

export const listAvailableArtifacts = (): Promise<{ configured: boolean; source: 'local' | 'http' | null; host: string | null; bundles: AvailableArtifact[]; error?: string }> =>
  apiGet('/api/marketplace/available', 'list available artifacts');

export async function refreshRegistry(): Promise<void> {
  const r = await authFetch('/api/marketplace/refresh', { method: 'POST' });
  if (!r.ok) throw new Error(`refresh failed: ${r.status}`);
}

export const getAvailableArtifact = (ref: string): Promise<AvailableArtifactDetail> =>
  apiGet(`/api/marketplace/available/${encodeURIComponent(ref)}`, 'get available artifact');

/** Rich detail for an installed plugin (readme/payload/compatibility), read from its
 *  stored manifest — the installed analogue of getAvailableArtifact. */
export interface InstalledArtifactDetail {
  id: string;
  version: string;
  type: string;
  publisher: { id: string; name: string } | null;
  description?: string | null;
  readme?: string;
  license?: string | null;
  payload?: ArtifactPayloadMeta | null;
  capabilities: unknown[];
  compatible: boolean;
  ceVersion: string;
  compatibility?: { ceVersion: string };
  valid?: boolean;
  invalidReason?: AvailableArtifact['invalidReason'];
}

export const getInstalledArtifact = (id: string): Promise<InstalledArtifactDetail> =>
  apiGet(`/api/marketplace/installed/${encodeURIComponent(id)}`, 'get installed artifact');

/** A content pack install answers 200 even when a step failed: check `status`. */
export interface InstallArtifactResult { id: string; version: string; status?: 'installed' | 'failed'; failedStep?: number | null; error?: string }
export const installArtifact = (ref: string, acknowledgedCapabilities: unknown[]): Promise<InstallArtifactResult> =>
  authFetch('/api/marketplace/install', jbody({ ref, acknowledgedCapabilities }, 'POST')).then((r) => okJson<InstallArtifactResult>(r, 'install artifact'));

export const getPublishStatus = (): Promise<{ configured: boolean; repo: string | null }> =>
  apiGet('/api/marketplace/publish/status', 'get publish status');

export const publishArtifact = (ref: string): Promise<{ prUrl: string; prNumber: number }> =>
  authFetch('/api/marketplace/publish', jbody({ ref }, 'POST')).then((r) => okJson<{ prUrl: string; prNumber: number }>(r, 'publish artifact'));

export async function setArtifactEnabled(id: string, enabled: boolean): Promise<void> {
  const endpoint = enabled ? 'enable' : 'disable';
  const r = await authFetch(`/api/marketplace/${encodeURIComponent(id)}/${endpoint}`, { method: 'POST' });
  if (!r.ok) throw new Error(`set artifact ${endpoint} failed: ${r.status}`);
}

export const rollbackArtifact = (id: string, version: string): Promise<void> =>
  authFetch(`/api/marketplace/${encodeURIComponent(id)}/rollback`, jbody({ version }, 'POST')).then(async (r) => {
    if (!r.ok) throw new Error(`rollback artifact failed: ${r.status}`);
  });

export async function removeArtifact(id: string, version?: string): Promise<void> {
  const qs = version ? `?version=${encodeURIComponent(version)}` : '';
  await apiDelete(`/api/marketplace/${encodeURIComponent(id)}${qs}`, 'remove artifact');
}

/** What removing a plugin would stop, and how much it copied (design 2026-11-20). */
export interface RemovalPlan {
  running: Array<{ kind: 'copy' | 'check' | 'import'; id: string; label: string; status: string }>;
  copies: number;
  copiedBytes: number;
}
export type RemoveKeep = 'all' | 'settings' | 'nothing';

export const getRemovalPlan = (id: string): Promise<RemovalPlan> =>
  apiGet<RemovalPlan>(`/api/marketplace/${encodeURIComponent(id)}/removal`, 'plan the removal');

/** Stops the plugin's reads and checks, then removes it, keeping what was chosen. A 409 means
 *  something did not stop in time: the error carries `stillStopping`, and nothing was removed. */
export async function removePlugin(id: string, keep: RemoveKeep): Promise<{ stopped: string[]; deletedCopies: number }> {
  const res = await authFetch(`/api/marketplace/${encodeURIComponent(id)}/remove`, jbody({ keep }, 'POST'));
  if (res.status === 409) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; stillStopping?: string[] };
    throw Object.assign(new Error(body.error ?? 'still stopping'), { stillStopping: body.stillStopping ?? [] });
  }
  return okJson(res, 'remove plugin');
}

/** What removing an installed content pack deletes and keeps, and who still holds its roles. */
export interface PackRemoval {
  roles: string[];
  layouts: string[];
  formsKept: string[];
  holders: PackRoleHolders[];
}
export interface PackRoleHolders { role: string; users: string[] }

export const getPackRemoval = (id: string): Promise<PackRemoval> =>
  apiGet<PackRemoval>(`/api/marketplace/${encodeURIComponent(id)}/removal`, 'plan the pack removal');

/** Removes an installed content pack. A 409 means a user still holds one of its roles: nothing was
 *  removed, and the answer names them. */
export async function removePack(id: string): Promise<{ ok: true } | { ok: false; error: string; holders: PackRoleHolders[] }> {
  const res = await authFetch(`/api/marketplace/${encodeURIComponent(id)}/detach`, { method: 'POST' });
  if (res.status === 409) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; holders?: PackRoleHolders[] };
    return { ok: false, error: body.error ?? 'a user still holds a role of this pack', holders: body.holders ?? [] };
  }
  await okJson<unknown>(res, 'remove pack');
  return { ok: true };
}

export async function detachArtifact(id: string): Promise<void> {
  const r = await authFetch(`/api/marketplace/${encodeURIComponent(id)}/detach`, { method: 'POST' });
  if (!r.ok) throw new Error(`detach failed: ${r.status}`);
}

// ── Marketplace registries (SP-C) ──────────────────────────────────────────────
export interface MarketplaceRegistry { id: string; name: string; kind: 'local' | 'http'; location: string; enabled: boolean; createdAt: string; updatedAt: string }
export interface RegistryInput { name: string; kind: 'local' | 'http'; location: string; enabled?: boolean }
export const listRegistries = (): Promise<MarketplaceRegistry[]> => apiGet('/api/marketplace/registries', 'list registries');
export const createRegistry = (i: RegistryInput): Promise<MarketplaceRegistry> => authFetch('/api/marketplace/registries', jbody(i, 'POST')).then((r) => okJson<MarketplaceRegistry>(r, 'create registry'));
export const updateRegistry = (id: string, i: Partial<RegistryInput>): Promise<MarketplaceRegistry> => authFetch(`/api/marketplace/registries/${encodeURIComponent(id)}`, jbody(i, 'PUT')).then((r) => okJson<MarketplaceRegistry>(r, 'update registry'));
export async function deleteRegistry(id: string): Promise<void> { const r = await authFetch(`/api/marketplace/registries/${encodeURIComponent(id)}`, { method: 'DELETE' }); if (!r.ok && r.status !== 204) throw new Error(`delete registry failed: ${r.status}`); }

export function buildOntology(
  id: string,
  opts: { path?: string; rebuild?: boolean },
  onProgress: (progress: OntologyBuildProgress) => void,
): { promise: Promise<OntologyDistribution>; cancel: () => void } {
  const token = getAccessToken();
  const tokenParam = token ? `${opts.rebuild ? '?' : '&'}access_token=${encodeURIComponent(token)}` : '';
  const url = (opts.rebuild
    ? `/api/terminology/ontology/${id}/rebuild`
    : `/api/terminology/ontology/${id}/build?path=${encodeURIComponent(opts.path ?? '')}`) + tokenParam;
  const eventSource = new EventSource(url);
  const promise = new Promise<OntologyDistribution>((resolve, reject) => {
    eventSource.addEventListener('progress', (event) => {
      try {
        onProgress(JSON.parse((event as MessageEvent).data) as OntologyBuildProgress);
      } catch {
        // Ignore malformed progress events; the terminal done/error event decides the outcome.
      }
    });
    eventSource.addEventListener('done', (event) => {
      eventSource.close();
      resolve(JSON.parse((event as MessageEvent).data) as OntologyDistribution);
    });
    eventSource.addEventListener('error', (event) => {
      const data = (event as MessageEvent).data;
      eventSource.close();
      reject(new Error(data ? ((JSON.parse(data) as { message?: string }).message ?? 'build failed') : 'connection lost'));
    });
  });
  return { promise, cancel: () => eventSource.close() };
}

// ── Workflow types & API client ───────────────────────────────────────────────

// ── Workflow node catalog (plugin-contributed + host) ──────────────────────────
export interface WorkflowNodeConfigField {
  key: string;
  label: string;
  type: 'text' | 'number' | 'boolean' | 'select' | 'multiselect' | 'file' | 'json';
  required?: boolean;
  default?: unknown;
  options?: { value: string; label: string }[];
  optionsSource?: string;
  detailSource?: string;
}
export interface WorkflowNodeDescriptor {
  id: string;                 // composite `${pluginId}:${declId}` for plugin nodes
  source: 'host' | 'plugin';
  pluginId?: string;
  label: string;
  kind: 'source' | 'transform' | 'sink';
  description: string;
  entrypoint?: string;
  ports: { inputs: { name: string }[]; outputs: { name: string }[] };
  capabilities: string[];
  config: WorkflowNodeConfigField[];
  /** Wire ABI for plugin nodes: 'items' = JSON {items,config} (default); 'bytes' = raw binary. */
  abi?: 'items' | 'bytes';
  /** For abi:'bytes' — the binary field name on the trigger item (default 'file'). */
  binaryField?: string;
}
export interface WorkflowNodeOption { value: string; label: string }

export async function fetchWorkflowNodes(): Promise<WorkflowNodeDescriptor[]> {
  const r = await authFetch('/api/workflows/nodes');
  if (!r.ok) throw new Error(`workflow nodes failed: ${r.status}`);
  const body = (await r.json()) as { nodes: WorkflowNodeDescriptor[] };
  return body.nodes;
}
export async function fetchNodeOptions(source: string, pluginId?: string): Promise<WorkflowNodeOption[]> {
  const q = pluginId ? `?pluginId=${encodeURIComponent(pluginId)}` : '';
  const r = await authFetch(`/api/workflows/node-options/${encodeURIComponent(source)}${q}`);
  if (!r.ok) return [];
  return (await r.json()) as WorkflowNodeOption[];
}
export async function fetchNodeDetail(source: string, value: string): Promise<Record<string, unknown>> {
  const r = await authFetch(`/api/workflows/node-detail/${encodeURIComponent(source)}?value=${encodeURIComponent(value)}`);
  if (!r.ok) return {};
  return (await r.json()) as Record<string, unknown>;
}
/** The bare decl id for a plugin descriptor (strip the `${pluginId}:` prefix). */
export function pluginNodeDeclId(d: WorkflowNodeDescriptor): string {
  return d.pluginId && d.id.startsWith(`${d.pluginId}:`) ? d.id.slice(d.pluginId.length + 1) : d.id;
}

/** A server-side binary reference returned by the upload endpoint. */
export interface WorkflowBinaryRef {
  objectKey: string;
  contentType: string;
  fileName?: string;
  byteSize: number;
}

/**
 * Upload a file as an octet-stream body, scoped to a specific workflow.
 * Returns a `WorkflowBinaryRef` that can be passed to `executeWorkflowStream`
 * as a `files` entry so the engine seeds it onto the trigger item.
 */
export async function uploadWorkflowFile(workflowId: string, file: File): Promise<WorkflowBinaryRef> {
  const r = await authFetch(
    `/api/workflows/${encodeURIComponent(workflowId)}/uploads?filename=${encodeURIComponent(file.name)}`,
    { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file },
  );
  if (!r.ok) throw new Error(`upload failed: ${r.status}`);
  return r.json() as Promise<WorkflowBinaryRef>;
}

export interface Workflow {
  id: string;
  name: string;
  description: string | null;
  definition: { nodes: unknown[]; edges: unknown[] };
  enabled: boolean;
  createdBy: string | null;
  createdAt?: string;
  updatedAt?: string;
  protected?: boolean;
}

/**
 * An opaque reference to a server-side workflow secret (SEC-06). The detail
 * fetch (`GET /api/workflows/:id`) returns these in place of plaintext secrets
 * (webhook `data.secret`, HTTP node `data.config.headers`) — the value is
 * write-only, so the builder shows a masked "secret is set" state and round-trips
 * an untouched ref back unchanged on save. Mirrors `SecretValue` in
 * `@openldr/workflows` (secret-fields.ts).
 */
export type SecretRef = { secretRef: string };

/** A secret field value: plaintext (new/edited) or an opaque store reference (unchanged). */
export type SecretValue = string | SecretRef;

/** Type guard: is this value an opaque secret-store reference (vs. plaintext)? */
export function isSecretRef(v: unknown): v is SecretRef {
  return !!v && typeof v === 'object' && typeof (v as { secretRef?: unknown }).secretRef === 'string';
}

// Per-node execution event protocol (mirrors @openldr/workflows RunEvent on the server).
export type LogLevel = 'log' | 'info' | 'warn' | 'error';

export interface LogEntry {
  nodeId: string;
  level: LogLevel;
  message: string;
  ts: number;
}

export interface NodeRunResult {
  nodeId: string;
  type: string;
  label?: string;
  status: 'success' | 'error' | 'skipped';
  output?: unknown;
  /** Structured result metadata (e.g. a plugin sink's import summary). Undefined for most nodes. */
  meta?: unknown;
  error?: string;
  durationMs: number;
  logs?: LogEntry[];
}

export interface ExecuteResponse {
  status: 'completed' | 'failed';
  startedAt: string;
  finishedAt: string;
  results: NodeRunResult[];
}

export type RunEvent =
  | { type: 'node:start'; nodeId: string; nodeType: string }
  | { type: 'node:log'; entry: LogEntry }
  | { type: 'node:success'; nodeId: string; nodeType: string; input: unknown; output: unknown; durationMs: number; meta?: unknown }
  | { type: 'node:error'; nodeId: string; nodeType: string; error: string; durationMs: number }
  | { type: 'workflow:done'; status: 'completed' | 'failed' };

export async function fetchWorkflows(): Promise<Workflow[]> {
  const res = await authFetch('/api/workflows');
  if (!res.ok) throw new Error(`workflows list failed: ${res.status}`);
  return res.json() as Promise<Workflow[]>;
}

export async function fetchWorkflow(id: string): Promise<Workflow> {
  const res = await authFetch(`/api/workflows/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error(`workflow ${id} failed: ${res.status}`);
  return res.json() as Promise<Workflow>;
}

export async function createWorkflow(
  body: Omit<Workflow, 'createdAt' | 'updatedAt' | 'enabled' | 'description'> & Partial<Pick<Workflow, 'enabled' | 'description'>>,
): Promise<Workflow> {
  const res = await authFetch('/api/workflows', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  // okJson carries the server's reason, such as a webhook path another enabled workflow uses.
  return okJson<Workflow>(res, 'create workflow');
}

/** A disabled copy with a fresh webhook secret and its own sealed secrets (server side). */
export async function duplicateWorkflow(id: string): Promise<Workflow> {
  return authFetch(`/api/workflows/${encodeURIComponent(id)}/duplicate`, jbody({}, 'POST'))
    .then((r) => okJson<Workflow>(r, 'duplicate workflow'));
}

/**
 * Save a workflow. `enabled` and `description` may be left out: the server then keeps the stored
 * ones. The editor leaves them out, so its Save never turns a workflow on (review C7-1).
 */
export async function updateWorkflow(
  id: string,
  body: Omit<Workflow, 'createdAt' | 'updatedAt' | 'enabled' | 'description'> & Partial<Pick<Workflow, 'enabled' | 'description'>>,
): Promise<Workflow> {
  const res = await authFetch(`/api/workflows/${encodeURIComponent(id)}`, {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  return okJson<Workflow>(res, 'update workflow');
}

/** Turn a workflow on or off and change nothing else. Enabling is refused (409) when another
 *  enabled workflow uses its webhook path; the message names it. */
export async function setWorkflowEnabled(id: string, enabled: boolean): Promise<Workflow> {
  const res = await authFetch(`/api/workflows/${encodeURIComponent(id)}/enabled`, {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled }),
  });
  return okJson<Workflow>(res, enabled ? 'enable workflow' : 'disable workflow');
}

export async function deleteWorkflow(id: string): Promise<void> {
  const res = await authFetch(`/api/workflows/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`delete workflow failed: ${res.status}`);
}

/** Restore a seeded system workflow to its default definition. The webhook secret is preserved
 *  server-side whenever there is one to keep — whether it was stored as a `{ secretRef }` or, on
 *  an unsealed graph, as plaintext. `secretPreserved: false` means the stored graph held no
 *  webhook secret at all, so a placeholder was minted; it CANNOT be handed out (workflow secrets
 *  are write-only, SEC-06), so the operator must set a new one on the trigger and distribute that. */
export async function resetWorkflow(id: string): Promise<{ ok: true; secretPreserved: boolean }> {
  return authFetch(`/api/workflows/${encodeURIComponent(id)}/reset`, jbody({}, 'POST'))
    .then((r) => okJson<{ ok: true; secretPreserved: boolean }>(r, 'reset workflow'));
}

/**
 * Stream execution events. `onEvent` receives each per-node RunEvent; the final
 * `event: done` frame carries the batch summary, which is returned to the caller
 * (mirrors the standalone `workflowApi.executeStream`). The `event: error` frame
 * throws.
 */
export async function executeWorkflowStream(
  id: string,
  onEvent: (evt: RunEvent) => void,
  opts: { input?: unknown; signal?: AbortSignal; files?: Record<string, WorkflowBinaryRef> } = {},
): Promise<ExecuteResponse | null> {
  const token = getAccessToken();
  const body: Record<string, unknown> = { input: opts.input };
  if (opts.files) body.files = opts.files;
  const res = await fetch(`/api/workflows/${encodeURIComponent(id)}/execute-stream`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
    signal: opts.signal,
  });
  if (!res.ok || !res.body) throw new Error(`execute failed: ${res.status}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalResult: ExecuteResponse | null = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';
    for (const frame of frames) {
      let eventType = 'message';
      const dataLines: string[] = [];
      for (const l of frame.split('\n')) {
        if (l.startsWith('event:')) eventType = l.slice(6).trim();
        else if (l.startsWith('data:')) dataLines.push(l.slice(5).trim());
      }
      if (dataLines.length === 0) continue;
      let parsed: unknown;
      try { parsed = JSON.parse(dataLines.join('\n')); } catch { continue; /* skip malformed frame */ }
      if (eventType === 'done') {
        finalResult = parsed as ExecuteResponse;
      } else if (eventType === 'error') {
        const msg = parsed && typeof parsed === 'object' && 'message' in parsed
          ? String((parsed as { message: unknown }).message)
          : 'Stream error';
        throw new Error(msg);
      } else {
        onEvent(parsed as RunEvent);
      }
    }
  }
  return finalResult;
}

// ── Workflow run history ───────────────────────────────────────────────────────

/** One time a long job was cut off, and how it came back (design 2026-11-18-interrupted-jobs). */
export interface JobInterruption {
  id: string;
  at: string;
  cause: 'server-restart' | 'lease-expired' | 'attempts-exhausted';
  phase: string | null;
  resumedAt: string | null;
  resumedBy: 'self' | 'person' | null;
  continuedAs: string | null;
}

export interface WorkflowReceipt {
  /** Present on the list: each recorded interruption of this run. */
  interruptions?: JobInterruption[];
  id: string;
  workflowId: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'interrupted' | 'cancelled';
  runId: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  reason: string | null;
  outcome: {
    runId: string;
    correlationId: string | null;
    status: 'completed' | 'failed';
    error: string | null;
    nodeMeta: Record<string, unknown>;
  } | null;
}

export async function fetchWorkflowReceipts(
  id: string, opts: { limit: number; offset: number },
): Promise<WorkflowReceipt[]> {
  const qs = new URLSearchParams({ limit: String(opts.limit), offset: String(opts.offset) });
  const res = await authFetch(`/api/workflows/${encodeURIComponent(id)}/receipts?${qs}`);
  if (!res.ok) throw new Error(`workflow receipts failed: ${res.status}`);
  return res.json() as Promise<WorkflowReceipt[]>;
}

/** What Continue would do, without doing it: whether the workflow changed since the run was cut. */
export async function checkWorkflowReceiptContinue(id: string, requestId: string): Promise<{ definitionChanged: boolean }> {
  const res = await authFetch(`/api/workflows/${encodeURIComponent(id)}/receipts/${encodeURIComponent(requestId)}/continue`);
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `continue check failed: ${res.status}`);
  return res.json() as Promise<{ definitionChanged: boolean }>;
}

/** Continue on an interrupted run: a new run with its stored input. */
export async function continueWorkflowReceipt(id: string, requestId: string): Promise<{ runId: string; definitionChanged: boolean }> {
  const res = await authFetch(`/api/workflows/${encodeURIComponent(id)}/receipts/${encodeURIComponent(requestId)}/continue`, { method: 'POST' });
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? `continue failed: ${res.status}`);
  return res.json() as Promise<{ runId: string; definitionChanged: boolean }>;
}

export async function fetchWorkflowReceipt(id: string, requestId: string): Promise<WorkflowReceipt> {
  const res = await authFetch(`/api/workflows/${encodeURIComponent(id)}/receipts/${encodeURIComponent(requestId)}`);
  if (!res.ok) throw new Error(`workflow receipt failed: ${res.status}`);
  return res.json() as Promise<WorkflowReceipt>;
}

export interface WorkflowRunSummary {
  id: string;
  workflowId: string;
  triggerSource: 'manual' | 'schedule' | 'webhook' | 'ingest' | 'event';
  status: 'completed' | 'failed';
  startedAt: string;
  finishedAt: string;
  error: string | null;
  result: unknown;
}

export async function fetchWorkflowRuns(
  id: string,
  opts: { limit?: number; offset?: number } = {},
): Promise<WorkflowRunSummary[]> {
  const qs = new URLSearchParams();
  if (opts.limit != null) qs.set('limit', String(opts.limit));
  if (opts.offset != null) qs.set('offset', String(opts.offset));
  const res = await authFetch(`/api/workflows/${encodeURIComponent(id)}/runs${qs.toString() ? `?${qs}` : ''}`);
  if (!res.ok) throw new Error(`workflow runs failed: ${res.status}`);
  return res.json() as Promise<WorkflowRunSummary[]>;
}

export async function fetchWorkflowRun(runId: string): Promise<WorkflowRunSummary> {
  const res = await authFetch(`/api/workflows/runs/${encodeURIComponent(runId)}`);
  if (!res.ok) throw new Error(`workflow run failed: ${res.status}`);
  return res.json() as Promise<WorkflowRunSummary>;
}

// ── Map to FHIR node: targets, suggestions, test, code lists ──────────────────
/** One sample row's result from the Test route. A reason never holds a value from the row. */
export type MapTestResult =
  /** `notes`: what the row held that is not stored, by name only. Absent when there is none. */
  | { ok: true; kind: 'fhir' | 'form' | 'mapped'; resourceTypes: string[]; resources: unknown[]; notes?: string[] }
  | { ok: false; reason: string; field?: string };
export interface MapSuggestionView { targetPath: string; field: string; score: number }
/** A concept map the install holds. The lab's own map has `local` true and an empty name. */
/** A code list for the code list rule. The lab's own list (`local`) names the source systems of its rows. */
export interface MapCodeList { url: string; name: string; local: boolean; sourceSystems: string[] }
export interface MapTestInput {
  config: { targetId: string; formIds: string[]; mappings: unknown[] };
  items: Record<string, unknown>[];
}

export const fetchMapTargets = (locale: string): Promise<MapTarget[]> =>
  apiGet<{ targets: MapTarget[] }>(`/api/workflows/map/targets?locale=${encodeURIComponent(locale)}`, 'list map targets').then((b) => b.targets);
export const suggestMapping = (input: { targetId: string; fieldNames: string[]; locale?: string }): Promise<MapSuggestionView[]> =>
  authFetch('/api/workflows/map/suggest', jbody(input, 'POST'))
    .then((r) => okJson<{ suggestions: MapSuggestionView[] }>(r, 'suggest a mapping'))
    .then((b) => b.suggestions);
export const testMapping = (input: MapTestInput): Promise<MapTestResult[]> =>
  authFetch('/api/workflows/map/test', jbody(input, 'POST'))
    .then((r) => okJson<{ results: MapTestResult[] }>(r, 'test the mapping'))
    .then((b) => b.results);
export const fetchMapCodeLists = (): Promise<MapCodeList[]> =>
  apiGet<{ codeLists: MapCodeList[] }>('/api/workflows/map/code-lists', 'list code lists').then((b) => b.codeLists);

export interface WorkflowDatasetSummary {
  name: string;
  rowCount: number;
  workflowId: string | null;
  updatedAt?: string;
  publishedTable?: string | null;
}

export async function fetchWorkflowDatasets(): Promise<WorkflowDatasetSummary[]> {
  const res = await authFetch('/api/workflows/datasets');
  if (!res.ok) throw new Error(`datasets failed: ${res.status}`);
  return res.json() as Promise<WorkflowDatasetSummary[]>;
}

// ── Connectors (SP-5b) ─────────────────────────────────────────────────────────
export interface Connector {
  id: string;
  name: string;
  pluginId: string | null;
  type: string | null;
  kind: string;
  allowedHost: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface SinkPluginRef { id: string; version: string; enabled: boolean }
export interface ConnectorMetadataCounts {
  dataElements: number; orgUnits: number; categoryOptionCombos: number; programs: number; programStages: number;
}
export type ConnectorTestResult =
  | { ok: true; metadata?: ConnectorMetadataCounts }
  // hint: the server's advice for a failure it recognises (demo.4 item 7).
  | { ok: false; error: string; hint?: 'tlsCertificate' };
export interface ConnectorCreateInput {
  name: string; pluginId?: string; type?: string; config: Record<string, string>; allowedHost?: string;
}
export interface ConnectorUpdateInput {
  name?: string; config?: Record<string, string>; allowedHost?: string | null; enabled?: boolean;
}

// --- Settings > Network: trusted certificates and workflow hosts (/api/network) -----------------

export interface TrustedCertificate {
  fingerprint: string;
  subject: string;
  validTo: string;
  expired: boolean;
  state: 'in-use' | 'added' | 'removed' | 'outside' | 'unknown';
}
export interface CertificatePreview { pem: string; fingerprint: string; subject: string; validTo: string; expired: boolean }
export interface NetworkTrust {
  mode: 'editable' | 'not-configured' | 'set-outside' | 'damaged';
  /** A lock on the list. `stuck` means it is old enough to be removed by a person. */
  lock?: { since: string; stuck: boolean };
  certificates: TrustedCertificate[];
}
export interface WorkflowHostRow { host: string; source: 'setting' | 'server' }
export interface WorkflowHostsView { self: { on: boolean; origin: string }; hosts: WorkflowHostRow[] }

/**
 * A refusal from /api/network. `code` is the server's own word for it, such as 'private-key' or
 * 'busy', or its plain line for a bad host or address. `changed` is true when the change was made
 * and only its audit record failed.
 */
export class NetworkError extends Error {
  constructor(readonly code: string, readonly status: number, readonly changed: boolean) {
    super(code);
    this.name = 'NetworkError';
  }
}
async function networkCall<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await authFetch(url, init);
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { error?: unknown; changed?: unknown } | null;
    throw new NetworkError(typeof body?.error === 'string' && body.error ? body.error : String(res.status), res.status, body?.changed === true);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}
export const getNetworkTrust = (): Promise<NetworkTrust> => networkCall<NetworkTrust>('/api/network/trust');
export const previewTrustCertificate = (from: { address: string } | { text: string }): Promise<{ certificates: CertificatePreview[] }> =>
  networkCall('/api/network/trust/preview', jbody(from, 'POST'));
export const addTrustCertificate = (pem: string): Promise<TrustedCertificate> => networkCall('/api/network/trust', jbody({ pem }, 'POST'));
export const removeTrustCertificate = (fingerprint: string): Promise<void> =>
  networkCall(`/api/network/trust/${encodeURIComponent(fingerprint)}`, { method: 'DELETE' });
export const unlockTrust = (): Promise<{ removed: boolean }> => networkCall('/api/network/trust/unlock', { method: 'POST' });
export const getWorkflowHosts = (): Promise<WorkflowHostsView> => networkCall<WorkflowHostsView>('/api/network/workflow-hosts');
export const addWorkflowHost = (host: string): Promise<void> => networkCall('/api/network/workflow-hosts', jbody({ host }, 'POST'));
export const removeWorkflowHost = (host: string): Promise<void> =>
  networkCall(`/api/network/workflow-hosts/${encodeURIComponent(host)}`, { method: 'DELETE' });
export const setWorkflowSelf = (on: boolean): Promise<{ on: boolean; origin: string }> =>
  networkCall('/api/network/workflow-hosts/self', jbody({ on }, 'PUT'));

export const listConnectors = (): Promise<Connector[]> =>
  apiGet<Connector[]>('/api/connectors', 'list connectors');
export interface ConnectorConfigView { config: Record<string, string>; secretsSet: Record<string, boolean> }
export const getConnectorConfig = (id: string): Promise<ConnectorConfigView> =>
  apiGet<ConnectorConfigView>(`/api/connectors/${encodeURIComponent(id)}/config`, 'read connector configuration');
export const listSinkPlugins = (): Promise<SinkPluginRef[]> =>
  apiGet<SinkPluginRef[]>('/api/connectors/sink-plugins', 'list sink plugins');
export const createConnector = (input: ConnectorCreateInput): Promise<Connector> =>
  authFetch('/api/connectors', jbody(input, 'POST')).then((r) => okJson<Connector>(r, 'create connector'));
export const updateConnector = (id: string, input: ConnectorUpdateInput): Promise<Connector> =>
  authFetch(`/api/connectors/${encodeURIComponent(id)}`, jbody(input, 'PUT')).then((r) => okJson<Connector>(r, 'update connector'));
export const deleteConnector = (id: string): Promise<void> =>
  apiDelete(`/api/connectors/${encodeURIComponent(id)}`, 'delete connector');
export const testConnector = (id: string): Promise<ConnectorTestResult> =>
  authFetch(`/api/connectors/${encodeURIComponent(id)}/test`, { method: 'POST' }).then((r) => okJson<ConnectorTestResult>(r, 'test connector'));

// Mirrors DiagnoseResult in packages/bootstrap/src/connector-diagnose.ts.
export type DiagnoseStepId = 'config' | 'dns' | 'browser' | 'tcp' | 'login' | 'version';
export type DiagnoseStatus = 'pass' | 'warn' | 'fail' | 'skip';
export interface DiagnoseStep { id: DiagnoseStepId; status: DiagnoseStatus; detail?: string; hint?: string }
export interface DiagnoseResult { ok: boolean; steps: DiagnoseStep[] }
export const diagnoseConnector = (id: string): Promise<DiagnoseResult> =>
  authFetch(`/api/connectors/${encodeURIComponent(id)}/diagnose`, { method: 'POST' }).then((r) => okJson<DiagnoseResult>(r, 'diagnose connector'));

// Mirrors SetupReport in packages/bootstrap/src/setup-checks.ts. Studio cannot import bootstrap,
// so the id and hint lists are repeated here; SetupChecks.test.tsx checks each has its strings.
export const SETUP_CHECK_IDS = ['adapters', 'signIn', 'secretsKey', 'labName', 'timeZone', 'connectors', 'sync', 'facilities'] as const;
export const SETUP_HINTS = [
  'adapterDown', 'adapterDegraded', 'signInOff', 'signInSetup', 'secretsKeyMissing', 'labNameDefault', 'timeZoneEmpty',
  'timeZoneSqlServer', 'connectorFailed', 'syncIncomplete', 'syncFailing', 'syncHistoryElsewhere', 'facilitiesUnmatched', 'checkError',
] as const;
export type SetupStatus = 'pass' | 'warn' | 'fail' | 'skip';
export interface SetupCheck { id: (typeof SETUP_CHECK_IDS)[number]; status: SetupStatus; detail?: string; hint?: (typeof SETUP_HINTS)[number]; fix?: string }
export interface SetupReport { ok: boolean; checks: SetupCheck[] }
export const runSetupChecks = (): Promise<SetupReport> =>
  authFetch('/api/settings/setup-checks', { method: 'POST' }).then((r) => okJson<SetupReport>(r, 'run setup checks'));

// Sample data, as `openldr db seed` loads it (apps/server/src/sample-data-routes.ts). The server
// allows it only on an install that holds no lab data, and checks again on the load itself.
export const fetchSampleDataAllowed = (): Promise<boolean> =>
  authFetch('/api/settings/sample-data').then((r) => okJson<{ allowed: boolean }>(r, 'check sample data')).then((b) => b.allowed === true);
/** A 409 (`has_lab_data`, `sample_data_busy`) or a 500 rejects with the server's sentence. */
export const loadSampleData = (): Promise<void> =>
  authFetch('/api/settings/sample-data', { method: 'POST' }).then((r) => okJson<unknown>(r, 'load sample data')).then(() => undefined);

// Import plugins that can read a host connector, and whether an admin allowed each one.
/** A plugin that may be switched on for a connector. `use` is why it is offered: it imports from
 *  the connector, or it declares host:connectors. */
export interface ConnectorImportPlugin { id: string; version: string; allowed: boolean; use: 'import' | 'connector' }
export const listConnectorImportPlugins = (id: string): Promise<ConnectorImportPlugin[]> =>
  authFetch(`/api/connectors/${encodeURIComponent(id)}/import-plugins`).then((r) => okJson<ConnectorImportPlugin[]>(r, 'list import plugins'));
export const setConnectorImportPlugin = (id: string, pluginId: string, allowed: boolean): Promise<ConnectorImportPlugin[]> =>
  authFetch(`/api/connectors/${encodeURIComponent(id)}/import-plugins/${encodeURIComponent(pluginId)}`, {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ allowed }),
  }).then((r) => okJson<ConnectorImportPlugin[]>(r, 'set plugin access'));

/** Authenticated download of a produced workflow artifact (objectKey under workflow-artifacts/). */
export async function downloadWorkflowArtifact(objectKey: string, fileName: string): Promise<void> {
  const path = objectKey.split('/').map(encodeURIComponent).join('/');
  const r = await authFetch(`/api/workflows/artifacts/${path}`);
  if (!r.ok) throw new Error(`download failed: ${r.status}`);
  const blob = await r.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = fileName;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

// ── Payload lifecycle activity (S4) ────────────────────────────────────────────
export interface LifecycleStageEntry { stage: string; status: string; at: string; runId?: string; detail?: string }
export interface Lifecycle { correlationId: string; status: string; stages: LifecycleStageEntry[]; runIds: string[] }
export interface RecentPayload { correlationId: string; workflowId: string; source: string | null; startedAt: string; currentStage: string; status: string }

export const fetchActivity = (limit = 200): Promise<RecentPayload[]> =>
  authFetch(`/api/activity?limit=${limit}`).then((r) => okJson<RecentPayload[]>(r, 'list activity'));
export const fetchLifecycle = (id: string): Promise<Lifecycle> =>
  authFetch(`/api/activity/${encodeURIComponent(id)}`).then((r) => okJson<Lifecycle>(r, 'load lifecycle'));

/** How far the warehouse is behind the records saved. Mirrors `WarehouseStatus` in @openldr/bootstrap. */
export interface WarehouseStatus {
  head: number;
  cursor: number;
  behind: number;
  waitingRetry: number;
  oldestWaitingAt: string | null;
  readAt: string;
  appliedPerSecond: number | null;
  secondsLeft: number | null;
  fallingBehind: boolean;
  /** True while the server rebuilds a pack's datasets. Absent from a server older than pack datasets. */
  datasetsBuilding?: boolean;
}
export const fetchWarehouseStatus = (): Promise<WarehouseStatus> =>
  authFetch('/api/warehouse/status').then((r) => okJson<WarehouseStatus>(r, 'load warehouse status'));

// ── Plugin UI surface (SP-A1b) ─────────────────────────────────────────────────

export interface PluginUiEntry {
  id: string;
  version: string;
  /** `iconPaths`: the plugin's own sidebar icon, SVG path `d` strings on a 24x24 grid. Absent when
   *  the plugin has none, and from older servers; `icon` is then the icon. */
  nav: { label: string; icon: string; section: string; iconPaths?: string[] };
  uiSdkVersion: string;
  hasWebview: boolean;
  hasDeclarative: boolean;
  declarative: unknown | null;
  /** Dashboard card and side panel, minus any an admin switched off. Older servers omit it. */
  sites?: PluginUiSites;
  /** Who may open the page: any one of these roles or capabilities. Both empty means everyone.
   *  Older servers omit them. */
  requiredRoles?: string[];
  requiredCapabilities?: string[];
  /** The permission keys this plugin declares. Older servers omit it. */
  permissionKeys?: string[];
  /** Devices on this PC the plugin's active version was granted. Older servers omit it, which
   *  means none. */
  devices?: { serial: boolean };
}

/** Places outside its own page where a plugin draws its ui.html. Mirrors UiSites in @openldr/marketplace. */
export interface PluginUiSites {
  widget?: { title: string; height: 'small' | 'medium' | 'large' };
  panel?: { title: string };
}
export type PluginSiteKey = 'widget' | 'panel';
export interface PluginSitesState { declared: PluginUiSites; off: PluginSiteKey[] }

export const getPluginSites = (id: string): Promise<PluginSitesState> =>
  apiGet<PluginSitesState>(`/api/marketplace/${encodeURIComponent(id)}/sites`, 'read plugin sites');

export const setPluginSite = (id: string, site: PluginSiteKey, on: boolean): Promise<PluginSitesState> =>
  authFetch(`/api/marketplace/${encodeURIComponent(id)}/sites`, jbody({ site, on }, 'PUT'))
    .then((r) => okJson<PluginSitesState>(r, 'save plugin site'));

export const listPluginUis = (): Promise<PluginUiEntry[]> =>
  apiGet<PluginUiEntry[]>('/api/plugins/ui', 'list plugin UIs');

/** The plugin's page. With `version`, the server serves it only while that version is the active
 *  one: the version the studio's list named, and whose grants the studio goes by. */
export const pluginUiAssetUrl = (id: string, version?: string): string =>
  `/api/plugins/${encodeURIComponent(id)}/ui/asset${version !== undefined && version !== '' ? `?version=${encodeURIComponent(version)}` : ''}`;

export const pluginBrokerCall = (id: string, op: PluginBrokerOp): Promise<PluginRpcResult> =>
  authFetch(`/api/plugins/${encodeURIComponent(id)}/broker`, jbody({ op }, 'POST'))
    .then((r) => okJson<PluginRpcResult>(r, 'plugin broker call'));

// ── Update check ────────────────────────────────────────────────────────────
// Mirrors UpdateState in @openldr/bootstrap (update-check.ts). Nothing here starts
// an upgrade — the studio only reads the cached state and owns the on/off switch.

export interface UpdateState {
  enabled: boolean;
  running: string;
  latestVersion: string | null;
  releasedAt: string | null;
  notesUrl: string | null;
  firstSeenAt: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  updateAvailable: boolean;
}

export const fetchUpdateState = (): Promise<UpdateState> =>
  apiGet<UpdateState>('/api/update', 'update state');

export const setUpdateCheckEnabled = (enabled: boolean): Promise<{ enabled: boolean }> =>
  authFetch('/api/settings/update', jbody({ enabled }, 'PUT'))
    .then((r) => okJson<{ enabled: boolean }>(r, 'update check'));

// ── Notifications (bell) ────────────────────────────────────────────────────

export type NotificationPriority = 'info' | 'warning' | 'critical';
// Mirrors NotificationType in @openldr/bootstrap (notifications.ts). Adding a type
// here is only step 1 of 3: NOTIFICATION_TYPES in pages/Notifications.tsx drives the
// Type filter, TRIGGER_TYPES in pages/settings/NotificationPreferences.tsx drives the
// on/off rows AND the saved payload, and both need i18n
// `notifications.triggers.<type>` + `notifications.body.<type>` keys in en/fr/pt.
export type NotificationType =
  | 'sync_diverged' | 'sync_failed' | 'sync_quarantined'
  | 'plugin_crashed' | 'system_crashed' | 'auth_failed' | 'site_revoked'
  | 'terminology_import_done' | 'terminology_import_failed'
  | 'update_available'
  | 'central_changes_waiting';

export interface Notification {
  id: string;
  type: NotificationType;
  priority: NotificationPriority;
  title: string;
  body: string | null;
  linkTo: string | null;
  createdAt: string;
  readAt: string | null;
  metadata: Record<string, unknown> | null;
}

export interface NotificationListParams {
  limit?: number; offset?: number; unreadOnly?: boolean; type?: string; priority?: string;
}

export async function listNotifications(
  params: NotificationListParams = {},
): Promise<{ notifications: Notification[]; unreadCount: number; total: number }> {
  const qs = new URLSearchParams();
  if (params.limit != null) qs.set('limit', String(params.limit));
  if (params.offset != null) qs.set('offset', String(params.offset));
  if (params.unreadOnly) qs.set('unreadOnly', 'true');
  if (params.type) qs.set('type', params.type);
  if (params.priority) qs.set('priority', params.priority);
  const res = await authFetch(`/api/notifications?${qs.toString()}`);
  if (!res.ok) throw new Error(`notifications list failed: ${res.status}`);
  return res.json() as Promise<{ notifications: Notification[]; unreadCount: number; total: number }>;
}

export async function markNotificationsRead(ids: string[]): Promise<void> {
  await authFetch('/api/notifications/read', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }),
  });
}

export async function markAllNotificationsRead(): Promise<void> {
  await authFetch('/api/notifications/read-all', { method: 'POST' });
}

export async function getNotificationPrefs(): Promise<{ disabled: string[]; minPriority: NotificationPriority }> {
  const res = await authFetch('/api/notifications/preferences');
  if (!res.ok) return { disabled: [], minPriority: 'info' };
  return res.json() as Promise<{ disabled: string[]; minPriority: NotificationPriority }>;
}

export async function saveNotificationPrefs(
  prefs: { type: string; enabled: boolean }[], minPriority?: NotificationPriority,
): Promise<void> {
  const res = await authFetch('/api/notifications/preferences', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefs, minPriority }),
  });
  if (!res.ok) throw new Error('save preferences failed: ' + res.status);
}

// Patient index (docs/superpowers/specs/2026-10-12-patient-index-design.md). The server masks; these
// types carry whatever it sent. `ref` is opaque and dies with the server process.
export interface PatientIdentifierView { system: string | null; label: string | null; value: string }
export interface PatientRow {
  ref: string; id: string | null; name: string | null; sex: string | null; birthDate: string | null;
  ageYears: number | null; identifiers: PatientIdentifierView[];
  managingFacility: { reference: string; name: string | null } | null;
  active: boolean; replacedByRef: string | null; lastRequestAt: string | null; requestCount: number;
}
export interface PatientList { rows: PatientRow[]; total: number; masked: boolean }
/** The patient a merged record was merged into. `id` is null when masked. */
export interface PatientReplacement { ref: string; id: string | null; name: string | null }
export interface PatientDetail extends PatientRow {
  patientGuid: string | null; phone: string | null; email: string | null; masked: boolean;
  /** Null when the record was not merged or its replacement is gone. Absent from an older server. */
  replacedBy?: PatientReplacement | null;
}
export interface PatientRequestRow { authoredAt: string | null; panel: string | null; requester: string | null; status: string | null; resultCount: number }
export interface PatientRequestList { rows: PatientRequestRow[]; total: number }
export interface IdentifierSystemRow {
  system: string | null; label: string | null; labelSource: 'operator' | 'source' | 'none';
  patientCount: number; listColumn: boolean; searchable: boolean;
}
export interface IdentifierSystemList { rows: IdentifierSystemRow[]; total: number; ownedHere: boolean }

export function listPatients(p: { search?: string; status?: 'active' | 'merged' | 'all'; limit: number; offset: number }): Promise<PatientList> {
  const s = new URLSearchParams();
  if (p.search) s.set('search', p.search);
  if (p.status && p.status !== 'active') s.set('status', p.status);
  s.set('limit', String(p.limit));
  s.set('offset', String(p.offset));
  return apiGet<PatientList>(`/api/patients?${s}`, 'list patients');
}
export const getPatient = (ref: string): Promise<PatientDetail> =>
  apiGet<PatientDetail>(`/api/patients/${encodeURIComponent(ref)}`, 'open patient');
export const listPatientRequests = (ref: string, p: { limit: number; offset: number }): Promise<PatientRequestList> =>
  apiGet<PatientRequestList>(`/api/patients/${encodeURIComponent(ref)}/requests?limit=${p.limit}&offset=${p.offset}`, 'list patient requests');
export const listIdentifierSystems = (p: { limit: number; offset: number }): Promise<IdentifierSystemList> =>
  apiGet<IdentifierSystemList>(`/api/patients/identifier-systems?limit=${p.limit}&offset=${p.offset}`, 'list identifier systems');
export const saveIdentifierSystem = (i: { system: string; label: string | null; listColumn: boolean; searchable: boolean }): Promise<IdentifierSystemRow> =>
  authFetch('/api/patients/identifier-systems', jbody(i, 'PUT')).then((r) => okJson<IdentifierSystemRow>(r, 'save identifier system'));

// Patient duplicates (docs/superpowers/specs/2026-10-12-patient-duplicates-design.md).
// members holds at most 50 rows; memberCount is the real size of the group.
export interface DuplicateGroup {
  rule: 'identifier' | 'details';
  evidence: { system: string | null; label: string | null; text: string };
  members: PatientRow[];
  memberCount: number;
  pairs: number;
  dismissedPairs: number;
}
export interface DuplicateList { rows: DuplicateGroup[]; total: number; masked: boolean }
export const listPatientDuplicates = (p: { status: 'open' | 'dismissed' | 'all'; limit: number; offset: number }): Promise<DuplicateList> =>
  apiGet<DuplicateList>(`/api/patients/duplicates?status=${p.status}&limit=${p.limit}&offset=${p.offset}`, 'list duplicate patients');
export const dismissPatientDuplicates = (refs: string[], reason: string | null): Promise<{ changed: number }> =>
  authFetch('/api/patients/duplicates/dismiss', jbody({ refs, reason }, 'POST')).then((r) => okJson<{ changed: number }>(r, 'mark as not duplicates'));
export const restorePatientDuplicates = (refs: string[]): Promise<{ changed: number }> =>
  authFetch('/api/patients/duplicates/restore', jbody({ refs }, 'POST')).then((r) => okJson<{ changed: number }>(r, 'show duplicates again'));
export const downloadPatientDuplicatesCsv = (): Promise<void> =>
  downloadCsv('/api/patients/duplicates/export', 'patient-duplicates.csv', 'export duplicate patients');

// Settings > Backups (design 2026-12-11-openldr-backup).
export interface BackupEntry {
  name: string; startedAt: string; sizeBytes: number; complete: boolean; running: boolean;
  startedBy: string; error: string | null; databases: string[]; objects: number;
}
export interface BackupSchedule { enabled: boolean; time: string; keepDays: number }
export type BackupScheduleView = BackupSchedule & { timezone: string | null };

async function backupCall<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await authFetch(url, init);
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { error?: unknown } | null;
    throw new Error(typeof body?.error === 'string' && body.error ? body.error : String(res.status));
  }
  return (await res.json()) as T;
}
export const listBackups = (): Promise<BackupEntry[]> => backupCall('/api/backups');
/** Starts a backup and answers with its name once it has begun. A backup outlasts the gateway's
 *  120 s read timeout, so the page watches the list for the result. */
export const runBackup = (): Promise<{ name: string }> => backupCall('/api/backups?background=1', { method: 'POST' });
export const getBackupSchedule = (): Promise<BackupScheduleView> => backupCall('/api/backups/schedule');
export const saveBackupSchedule = (s: BackupSchedule): Promise<BackupSchedule> => backupCall('/api/backups/schedule', jbody(s, 'PUT'));
/** Fetches the tar with the sign-in and saves it, as the other Studio downloads do. A very large
 *  install is better copied with `openldr backup export`, which streams to disk. */
export async function downloadBackup(name: string): Promise<void> {
  const res = await authFetch(`/api/backups/${encodeURIComponent(name)}/download`);
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { error?: unknown } | null;
    throw new Error(typeof body?.error === 'string' && body.error ? body.error : String(res.status));
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = `openldr-backup-${name}.tar`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
