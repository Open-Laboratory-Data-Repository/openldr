// Browser-safe mirror of the Custom Query types.
//
// NOTE: the source of truth is the Zod schema in @openldr/dashboards/custom-query
// (CustomQueryParamSchema / CustomQuerySchema / CustomQueryInputSchema). The studio app
// deliberately does NOT depend on @openldr/dashboards (that would pull server-only DB deps —
// kysely / pg-mem — into the browser bundle; see apps/studio/src/dashboard/template.ts and the
// hand-maintained WidgetQuery in apps/studio/src/api.ts). These small, pure types are kept in
// sync by hand. If the shared schema changes, update this file too.

/** Parameter declaration for a Custom Query. Mirrors the report-builder ReportParam shape. */
export interface CustomQueryParam {
  id: string;
  label: string;
  type: 'text' | 'select' | 'daterange';
  required: boolean;
  optionsSql?: string;
}

/** Persisted, reusable live SQL query bound to a connector. */
export interface CustomQuery {
  id: string;
  name: string;
  connectorId: string;
  sql: string;
  params: CustomQueryParam[];
  /** The Query page group this query sits in, or null. Local to the install, never synced. */
  groupId?: string | null;
  /** The dataset this query owns (`q_<name>`), or null. */
  dataset?: string | null;
  /** Why this query cannot be saved as a dataset, or null when it can. */
  datasetRefusal?: QueryDatasetRefusal | null;
}

/** Mirrors QueryDatasetRefusal in @openldr/bootstrap. */
export type QueryDatasetRefusal = 'parameters' | 'connector' | 'pack' | 'central' | 'builtin' | 'engine';

/** A named group of custom queries on the Query page. */
export interface CustomQueryGroup {
  id: string;
  name: string;
}

/** Body accepted on create/update (id assigned server-side). */
export type CustomQueryInput = Omit<CustomQuery, 'id' | 'groupId'>;
