// apps/studio/src/query/api.ts
import { authFetch } from '@/api';
import type { CustomQuery, CustomQueryGroup, CustomQueryInput, CustomQueryParam } from './custom-query-types';

export interface RunResult { columns: { key: string; label: string }[]; rows: Record<string, unknown>[]; rowCount: number; ms: number; total?: number; hasMore?: boolean }
export interface ConnectorRef { id: string; name: string; type: string | null }
export interface QueryTransferFile {
  format: 'openldr.custom-queries'; version: number; exportedAt: string;
  queries: { name: string; sql: string; params: CustomQueryParam[]; group?: string }[];
}
export interface ImportResult { results: { name: string; outcome: 'created' | 'replaced' | 'skipped' | 'refused'; id: string; reason?: string }[] }
export interface DatasetRef { id: string; name: string; rowCount: number }
/** A dataset a content pack defines, or one a saved query owns. It is the warehouse table
 *  `dataset.<name>`. `connectorId` is the warehouse connector to browse it through, or null. */
export interface PackDatasetRef {
  name: string; ownerPack: string | null; sourceQueryId?: string | null; sourceQueryName?: string | null; group: string | null; rowCount: number | null; builtAt: string | null; buildMs: number | null;
  lastError: string | null; stale: boolean; connectorId: string | null;
}
export type ExplorerGroupKind = 'connector' | 'dataset';
/** A branch's groups, and the group each placed item sits in (null: none). */
export interface ExplorerGroups { groups: string[]; items: Record<string, string | null> }
export interface DatasetBuildResult { name: string; ok: boolean; rows?: number; ms?: number; error?: string }

async function j<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText);
  return res.json() as Promise<T>;
}

const dbQuery = (database?: string): string => (database === undefined ? '' : `?database=${encodeURIComponent(database)}`);

export const queryApi = {
  connectors: () => authFetch('/api/query/connectors').then(j<ConnectorRef[]>),
  /** Databases to show under a connector, or null when the tree goes straight to schemas. */
  databases: (id: string) => authFetch(`/api/query/connectors/${id}/databases`).then(j<{ databases: string[] | null }>).then((r) => r.databases),
  schemas: (id: string, database?: string) => authFetch(`/api/query/connectors/${id}/schemas${dbQuery(database)}`).then(j<string[]>),
  tables: (id: string, schema: string, database?: string) => authFetch(`/api/query/connectors/${id}/schemas/${schema}/tables${dbQuery(database)}`).then(j<string[]>),
  datasets: () => authFetch('/api/query/datasets').then(j<DatasetRef[]>),
  warehouseDatasets: () => authFetch('/api/query/warehouse-datasets').then(j<PackDatasetRef[]>),
  rebuildDataset: (name: string) => authFetch(`/api/query/warehouse-datasets/${encodeURIComponent(name)}/rebuild`, { method: 'POST' }).then(j<DatasetBuildResult>),
  /** Saves a custom query as the dataset `q_<name>` and builds it. A failed first build is in the result. */
  saveAsDataset: (id: string, name: string) =>
    authFetch(`/api/custom-queries/${encodeURIComponent(id)}/dataset`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) }).then(j<DatasetBuildResult>),
  removeDataset: (name: string) => authFetch(`/api/query/warehouse-datasets/${encodeURIComponent(name)}`, { method: 'DELETE' }).then(j<{ ok: true }>),
  // Groups of the Connectors and Datasets branches. Custom Queries has its own, above.
  explorerGroups: (kind: ExplorerGroupKind) => authFetch(`/api/query/groups/${kind}`).then(j<ExplorerGroups>),
  createExplorerGroup: (kind: ExplorerGroupKind, name: string) =>
    authFetch(`/api/query/groups/${kind}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) }).then(j<{ ok: true }>),
  /** With `to` null the group is removed and its items keep no group. */
  renameExplorerGroup: (kind: ExplorerGroupKind, from: string, to: string | null) =>
    authFetch(`/api/query/groups/${kind}/rename`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ from, to }) }).then(j<{ moved: number }>),
  /** Moves an item to a group, or to none with null. A group that does not exist yet is made. */
  moveExplorerItem: (kind: ExplorerGroupKind, itemId: string, group: string | null) =>
    authFetch(`/api/query/groups/${kind}/items`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ itemId, group }) }).then(j<{ ok: true }>),
  // The datasets/:name route returns { columns, rows, rowCount } with no `ms`, so omit it from the type.
  datasetRows: (name: string) => authFetch(`/api/query/datasets/${encodeURIComponent(name)}`).then(j<Omit<RunResult, 'ms'>>),
  run: (body: { connectorId: string; sql: string; params?: CustomQueryParam[]; values?: Record<string, unknown>; limit?: number; offset?: number }) =>
    authFetch('/api/query/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(j<RunResult>),
  paramOptions: (connectorId: string, optionsSql: string) =>
    authFetch('/api/query/param-options', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ connectorId, optionsSql }) }).then(j<unknown[]>),
  list: () => authFetch('/api/custom-queries').then(j<CustomQuery[]>),
  create: (input: CustomQueryInput) => authFetch('/api/custom-queries', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) }).then(j<{ id: string }>),
  update: (id: string, input: Partial<CustomQueryInput>) => authFetch(`/api/custom-queries/${id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) }).then(j<{ ok: true }>),
  exportQueries: (ids?: string[]) =>
    authFetch('/api/custom-queries/export', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ids ? { ids } : {}) }).then(j<QueryTransferFile>),
  importQueries: (body: { file: unknown; connectorName?: string; replace?: boolean }) =>
    authFetch('/api/custom-queries/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(j<ImportResult>),
  remove: (id: string) => authFetch(`/api/custom-queries/${id}`, { method: 'DELETE' }).then(j<{ ok: true }>),
  /** Moves a query into a group, or out of all groups with null. */
  moveQuery: (id: string, groupId: string | null) =>
    authFetch(`/api/custom-queries/${id}/group`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ groupId }) }).then(j<{ ok: true }>),
  groups: () => authFetch('/api/custom-query-groups').then(j<CustomQueryGroup[]>),
  createGroup: (name: string) =>
    authFetch('/api/custom-query-groups', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) }).then(j<{ id: string }>),
  renameGroup: (id: string, name: string) =>
    authFetch(`/api/custom-query-groups/${id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) }).then(j<{ ok: true }>),
  removeGroup: (id: string) => authFetch(`/api/custom-query-groups/${id}`, { method: 'DELETE' }).then(j<{ ok: true }>),
};
