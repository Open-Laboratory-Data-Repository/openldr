import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { dialectFor, exportCustomQueries, importCustomQueries, CustomQueryTransferError, explorerGroupName, QueryDatasetRuleError, type AppContext, type DatasetBuildResult, type DatasetListItem, type QueryDatasetRefusal } from '@openldr/bootstrap';
import { CustomQueryInputSchema, validateSelectSqlForSave } from '@openldr/dashboards';
import type { CustomQuery, CustomQueryGroupStore, CustomQueryStore, ExplorerGroupStore } from '@openldr/db';
import { holdsCapability, requireCapability } from './rbac';
import { recordAudit } from './audit-helper';
import { prepareSelect } from './run-stored-query';

const ROW_CAP = 1000;

export interface QueryRouteDeps {
  customQueries: CustomQueryStore;
  customQueryGroups: CustomQueryGroupStore;
  connectors: {
    list(): Promise<{ id: string; name: string; type: string | null; enabled: boolean }[]>;
    get(id: string): Promise<{ id: string; name: string; type: string | null; enabled: boolean } | null>;
    /** The database named in the connector's config, or '' when it is blank. */
    databaseOf(id: string): Promise<string>;
  };
  datasets: {
    list(): Promise<{ id: string; name: string; rowCount: number; publishedTable?: string | null }[]>;
    getByName(name: string): Promise<{ name: string; columns: unknown; rows: unknown[]; publishedTable?: string | null } | null>;
  };
  runConnectorSql(input: { connectorId: string; sql: string; rowCap?: number; offset?: number }): Promise<{ columns: { key: string; label: string }[]; rows: Record<string, unknown>[] }>;
  /** Datasets a content pack defines, kept as warehouse tables. Absent: the list is empty. */
  /** Saved queries as datasets (save a query as a dataset design). Absent: the query routes behave as
   *  before, and every query lists `dataset: null`. */
  queryDatasets?: {
    /** Each query's dataset name, or null, and why it may not become one, or null. */
    /** Runs `fn` holding a lock on query `queryId` that every process shares, so a dataset save, an edit
     *  and a delete of one query never overlap (Codex review of Task 4). */
    guard<T>(queryId: string, fn: () => Promise<T>): Promise<T>;
    states(queries: CustomQuery[]): Promise<Map<string, { dataset: string | null; refusal: QueryDatasetRefusal | null }>>;
    refusal(q: CustomQuery): Promise<QueryDatasetRefusal | null>;
    save(queryId: string, sql: string, name: string): Promise<DatasetBuildResult>;
    /** Throws QueryDatasetRuleError, writing nothing, when the change breaks the dataset rules. */
    follow(queryId: string, sql: string, params: unknown[]): Promise<void>;
    /** Throws when PostgreSQL refuses the drop; the dataset stays and the query must stay too. */
    remove(queryId: string): Promise<void>;
  };
  warehouseDatasets?: {
    /** `connectorId` is the warehouse connector the Query page browses the table through. */
    list(): Promise<Array<DatasetListItem & { connectorId: string | null }>>;
    /** Throws `no dataset named <name>` for an unknown name. A build that fails is in the result. */
    rebuild(name: string): Promise<DatasetBuildResult>;
    remove(name: string): Promise<void>;
  };
  /** Groups of the Connectors and Datasets branches. Absent: no groups. */
  explorerGroups?: Pick<ExplorerGroupStore, 'listGroups' | 'itemGroups' | 'createGroup' | 'renameGroup' | 'setItemGroup'>;
}

export function registerQueryRoutes(app: FastifyInstance<any, any, any, any>, ctx: AppContext, deps: QueryRouteDeps): void {
  const GUARD = { preHandler: requireCapability('query.run') };
  // Changing a saved query or a group needs its own permission (demo.4 item 13). Running, saving a
  // new query, copying and export stay with query.run.
  const MANAGE = { preHandler: [requireCapability('query.run'), requireCapability('query.manage')] };

  // ---- Custom Query CRUD ----
  app.get('/api/custom-queries', GUARD, async () => {
    const queries = await deps.customQueries.list();
    if (!deps.queryDatasets) return queries.map((q) => ({ ...q, dataset: null, datasetRefusal: null }));
    const states = await deps.queryDatasets.states(queries);
    return queries.map((q) => ({ ...q, dataset: states.get(q.id)?.dataset ?? null, datasetRefusal: states.get(q.id)?.refusal ?? null }));
  });

  // Save a query as a dataset: its rows kept as the warehouse table dataset.q_<name>, rebuilt when the
  // warehouse or the query changes.
  app.post('/api/custom-queries/:id/dataset', MANAGE, async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = z.object({ name: z.string().trim().min(1).max(100) }).safeParse(req.body);
    if (!body.success) { reply.code(400); return { error: body.error.message, reason: 'name' }; }
    if (!deps.queryDatasets) { reply.code(404); return { error: 'not found' }; }
    const qd = deps.queryDatasets;
    // Under the query's lock, read again inside it: an edit moving the query to another connector
    // cannot land between the check and the save.
    return qd.guard(id, async () => {
    const q = await deps.customQueries.get(id);
    if (!q) { reply.code(404); return { error: 'not found' }; }
    const refusal = await qd.refusal(q);
    if (refusal) { reply.code(400); return { error: `this query cannot be saved as a dataset: ${refusal}`, reason: refusal }; }
    let result: DatasetBuildResult;
    try {
      result = await qd.save(id, q.sql, body.data.name);
    } catch (e) {
      const message = (e as Error).message;
      if (e instanceof QueryDatasetRuleError) { reply.code(400); return { error: message, reason: 'sql' }; }
      if (message.startsWith('dataset name must be')) { reply.code(400); return { error: message, reason: 'name' }; }
      if (message.includes(' belongs to ') || message.includes(' already has the dataset ')) { reply.code(409); return { error: message }; }
      throw e;
    }
    await recordAudit(ctx, req, {
      action: 'dataset.createFromQuery', entityType: 'dataset', entityId: result.name, before: null, after: null,
      metadata: { queryId: id, queryName: q.name, ...result },
    });
    return result;
    });
  });

  app.get('/api/custom-queries/:id', GUARD, async (req, reply) => {
    const { id } = req.params as { id: string };
    const q = await deps.customQueries.get(id);
    if (!q) { reply.code(404); return { error: 'not found' }; }
    return q;
  });

  app.post('/api/custom-queries', GUARD, async (req, reply) => {
    const parsed = CustomQueryInputSchema.safeParse(req.body);
    if (!parsed.success) { reply.code(400); return { error: parsed.error.message }; }
    // The DB unique(name) constraint is the real guard; this pre-check is a best-effort
    // friendly error (TOCTOU: a concurrent create could still win the race).
    if (await deps.customQueries.getByName(parsed.data.name)) { reply.code(409); return { error: 'name already exists' }; }
    const id = `cq_${randomUUID().slice(0, 8)}`;
    const created = { id, ...parsed.data };
    await deps.customQueries.create(created);
    await recordAudit(ctx, req, {
      action: 'customQuery.create', entityType: 'customQuery', entityId: id, before: null, after: created,
    });
    return { id };
  });

  app.put('/api/custom-queries/:id', MANAGE, async (req, reply) => {
    const { id } = req.params as { id: string };
    // Under the query's lock, so the connector check below and a dataset save cannot overlap.
    return deps.queryDatasets ? deps.queryDatasets.guard(id, () => updateQuery(req, reply, id)) : updateQuery(req, reply, id);
  });

  async function updateQuery(req: FastifyRequest, reply: FastifyReply, id: string): Promise<unknown> {
    const existing = await deps.customQueries.get(id);
    if (!existing) { reply.code(404); return { error: 'not found' }; }
    const parsed = CustomQueryInputSchema.partial().safeParse(req.body);
    if (!parsed.success) { reply.code(400); return { error: parsed.error.message }; }
    if (parsed.data.name && parsed.data.name !== existing.name) {
      const clash = await deps.customQueries.getByName(parsed.data.name);
      if (clash && clash.id !== id) { reply.code(409); return { error: 'name already exists' }; }
    }
    if (deps.queryDatasets && parsed.data.connectorId !== undefined && parsed.data.connectorId !== existing.connectorId) {
      // A dataset is built in the warehouse. A query that owns one stays on the warehouse connector, or
      // the query would read another source while its dataset kept showing warehouse rows.
      const owned = (await deps.queryDatasets.states([existing])).get(id)?.dataset ?? null;
      if (owned) {
        reply.code(400);
        return { error: `this query has the dataset ${owned}; delete the dataset before moving the query to another connector`, reason: 'dataset' };
      }
    }
    if (deps.queryDatasets) {
      // A query with a dataset keeps it in step. A change that breaks the dataset rules (a parameter,
      // not one SELECT) is refused before the query is saved, so the query keeps its old SQL.
      try {
        await deps.queryDatasets.follow(id, parsed.data.sql ?? existing.sql, parsed.data.params ?? existing.params);
      } catch (e) {
        if (e instanceof QueryDatasetRuleError) { reply.code(400); return { error: (e as Error).message, reason: 'dataset' }; }
        throw e;
      }
    }
    await deps.customQueries.update(id, parsed.data);
    const after = (await deps.customQueries.get(id)) ?? { ...existing, ...parsed.data };
    await recordAudit(ctx, req, {
      action: 'customQuery.update', entityType: 'customQuery', entityId: id, before: existing, after,
    });
    return { ok: true };
  }

  app.delete('/api/custom-queries/:id', MANAGE, async (req, reply) => {
    const { id } = req.params as { id: string };
    return deps.queryDatasets ? deps.queryDatasets.guard(id, () => deleteQuery(req, reply, id)) : deleteQuery(req, reply, id);
  });

  async function deleteQuery(req: FastifyRequest, reply: FastifyReply, id: string): Promise<unknown> {
    const before = await deps.customQueries.get(id);
    if (deps.queryDatasets) {
      // Its dataset goes first. When PostgreSQL refuses the drop (a view depends on the table), the
      // dataset stays listed and the query stays, so the delete can be tried again.
      try {
        await deps.queryDatasets.remove(id);
      } catch (e) {
        reply.code(409);
        return { error: (e as Error).message };
      }
    }
    await deps.customQueries.remove(id);
    await recordAudit(ctx, req, {
      action: 'customQuery.delete', entityType: 'customQuery', entityId: id, before, after: null,
    });
    return { ok: true };
  }

  // ---- Groups ----
  // Groups only arrange the Query page list. They are local to this install and never synced.
  const GroupBody = z.object({ name: z.string().trim().min(1).max(200) });

  app.get('/api/custom-query-groups', GUARD, async () => deps.customQueryGroups.list());

  app.post('/api/custom-query-groups', MANAGE, async (req, reply) => {
    const parsed = GroupBody.safeParse(req.body);
    if (!parsed.success) { reply.code(400); return { error: parsed.error.message }; }
    if (await deps.customQueryGroups.getByName(parsed.data.name)) { reply.code(409); return { error: 'name already exists' }; }
    const created = { id: `cqg_${randomUUID().slice(0, 8)}`, name: parsed.data.name };
    await deps.customQueryGroups.create(created);
    await recordAudit(ctx, req, {
      action: 'customQueryGroup.create', entityType: 'customQueryGroup', entityId: created.id, before: null, after: created,
    });
    return { id: created.id };
  });

  app.put('/api/custom-query-groups/:id', MANAGE, async (req, reply) => {
    const { id } = req.params as { id: string };
    const existing = await deps.customQueryGroups.get(id);
    if (!existing) { reply.code(404); return { error: 'not found' }; }
    const parsed = GroupBody.safeParse(req.body);
    if (!parsed.success) { reply.code(400); return { error: parsed.error.message }; }
    const clash = await deps.customQueryGroups.getByName(parsed.data.name);
    if (clash && clash.id !== id) { reply.code(409); return { error: 'name already exists' }; }
    await deps.customQueryGroups.rename(id, parsed.data.name);
    await recordAudit(ctx, req, {
      action: 'customQueryGroup.update', entityType: 'customQueryGroup', entityId: id,
      before: existing, after: { id, name: parsed.data.name },
    });
    return { ok: true };
  });

  app.delete('/api/custom-query-groups/:id', MANAGE, async (req) => {
    const { id } = req.params as { id: string };
    const before = await deps.customQueryGroups.get(id);
    await deps.customQueryGroups.remove(id);
    await recordAudit(ctx, req, {
      action: 'customQueryGroup.delete', entityType: 'customQueryGroup', entityId: id, before, after: null,
    });
    return { ok: true };
  });

  const MoveBody = z.object({ groupId: z.string().min(1).nullable() });
  app.put('/api/custom-queries/:id/group', MANAGE, async (req, reply) => {
    const { id } = req.params as { id: string };
    const existing = await deps.customQueries.get(id);
    if (!existing) { reply.code(404); return { error: 'not found' }; }
    const parsed = MoveBody.safeParse(req.body);
    if (!parsed.success) { reply.code(400); return { error: parsed.error.message }; }
    const { groupId } = parsed.data;
    if (groupId !== null && !(await deps.customQueryGroups.get(groupId))) { reply.code(400); return { error: 'group not found' }; }
    await deps.customQueries.setGroup(id, groupId);
    await recordAudit(ctx, req, {
      action: 'customQuery.update', entityType: 'customQuery', entityId: id,
      before: existing, after: { ...existing, groupId },
    });
    return { ok: true };
  });

  // ---- Export and import ----
  const ExportBody = z.object({ ids: z.array(z.string()).optional() });
  app.post('/api/custom-queries/export', GUARD, async (req, reply) => {
    const parsed = ExportBody.safeParse(req.body ?? {});
    if (!parsed.success) { reply.code(400); return { error: parsed.error.message }; }
    return exportCustomQueries(
      { customQueries: deps.customQueries, customQueryGroups: deps.customQueryGroups, connectors: deps.connectors },
      parsed.data.ids ? { ids: parsed.data.ids } : undefined,
    );
  });

  const ImportBody = z.object({
    file: z.unknown(),
    connectorName: z.string().min(1).optional(),
    replace: z.boolean().optional(),
  });
  app.post('/api/custom-queries/import', GUARD, async (req, reply) => {
    const parsed = ImportBody.safeParse(req.body ?? {});
    if (!parsed.success) { reply.code(400); return { error: parsed.error.message }; }
    // A replace overwrites saved queries, so it is a change: it needs query.manage.
    if (parsed.data.replace && !holdsCapability(req.user!, 'query.manage')) {
      reply.code(403);
      return { error: 'insufficient capability', capability: 'query.manage' };
    }
    // Read the current rows first, so a replace can be audited with its before state.
    const beforeByName = new Map((await deps.customQueries.list()).map((q) => [q.name, q]));
    try {
      const result = await importCustomQueries(
        {
          customQueries: deps.customQueries, customQueryGroups: deps.customQueryGroups, connectors: deps.connectors,
          // A replace keeps the query's dataset in step, under the same lock as an edit.
          datasets: deps.queryDatasets ? { guard: deps.queryDatasets.guard, follow: deps.queryDatasets.follow } : undefined,
        },
        parsed.data.file,
        // Groups are arranged only by a caller with query.manage (Codex review C13-R1).
        { connectorName: parsed.data.connectorName, replace: parsed.data.replace ?? false, arrange: holdsCapability(req.user!, 'query.manage') },
      );
      for (const r of result.results) {
        if (r.outcome !== 'created' && r.outcome !== 'replaced') continue;
        const after = await deps.customQueries.get(r.id);
        await recordAudit(ctx, req, {
          action: r.outcome === 'created' ? 'customQuery.create' : 'customQuery.update',
          entityType: 'customQuery',
          entityId: r.id,
          before: r.outcome === 'created' ? null : (beforeByName.get(r.name) ?? null),
          after,
        });
      }
      return result;
    } catch (e) {
      if (e instanceof CustomQueryTransferError) { reply.code(400); return { error: e.message }; }
      throw e;
    }
  });

  // ---- Read-only execution ----
  const RunBody = z.object({
    connectorId: z.string().min(1),
    sql: z.string().min(1),
    params: z.array(z.any()).optional(),
    values: z.record(z.any()).optional(),
    limit: z.number().int().positive().max(ROW_CAP).optional(),
    offset: z.number().int().min(0).optional(),
  });

  app.post('/api/query/run', GUARD, async (req, reply) => {
    const parsed = RunBody.safeParse(req.body);
    if (!parsed.success) { reply.code(400); return { error: parsed.error.message }; }
    const c = await deps.connectors.get(parsed.data.connectorId);
    if (!c || !c.enabled) { reply.code(404); return { error: 'connector not found or disabled' }; }
    let inner: string;
    try {
      // Filled for the connector's engine. A type with no dialect is filled with none, and the
      // connector runner then refuses it.
      const dialect = (c.type ? dialectFor(c.type) : null) ?? undefined;
      inner = prepareSelect(parsed.data.sql, (parsed.data.params ?? []) as never, parsed.data.values ?? {}, dialect);
    } catch (e) { reply.code(400); return { error: (e as Error).message }; }
    // Always wrap with a LIMIT so an unbounded `select * from big_table` never streams every row
    // into memory; the requested limit is clamped to ROW_CAP. Pagination is delegated to
    // runConnectorSql, which wraps the inner SQL with a dialect-appropriate limit/offset clause.
    inner = inner.replace(/;\s*$/, '');
    const cap = Math.min(parsed.data.limit ?? ROW_CAP, ROW_CAP);
    // Read one extra row when a SQL Server page cannot carry a derived-table count.
    // The extra row is only a continuation probe, never part of the returned page.
    const probeNext = parsed.data.limit !== undefined && c.type === 'microsoft-sql';
    try {
      const started = Date.now();
      const { columns, rows } = await deps.runConnectorSql({ connectorId: parsed.data.connectorId, sql: inner, rowCap: cap + (probeNext ? 1 : 0), offset: parsed.data.offset ?? 0 });
      const capped = rows.slice(0, cap);
      // Total row count for the pagination control — only when the caller paginates (passes a
      // limit), since it costs a second aggregate query over the same statement. Skipped for
      // SQL Server: the count wraps the user SQL in a derived table (`… from (inner) as _q`), which
      // T-SQL rejects when the inner query ends in ORDER BY — so MSSQL results page without a total.
      let total: number | undefined;
      if (parsed.data.limit !== undefined && c.type !== 'microsoft-sql') {
        // The line feed ends a trailing `-- comment` in the person's SQL before the wrapper's end.
        const cnt = await deps.runConnectorSql({ connectorId: parsed.data.connectorId, sql: `select count(*) as _n from (${inner}\n) as _q` });
        total = Number(Object.values(cnt.rows[0] ?? {})[0] ?? capped.length);
      }
      return { columns, rows: capped, rowCount: capped.length, ms: Date.now() - started, ...(total !== undefined ? { total } : {}), ...(probeNext ? { hasMore: rows.length > cap } : {}) };
    } catch (e) { reply.code(400); return { error: (e as Error).message }; }
  });

  // ---- Connector introspection ----
  // Postgres, SQL Server, and MySQL/MariaDB are all supported: the run path (`runConnectorSql` →
  // `planPagination`) is dialect-aware (Postgres LIMIT/OFFSET, SQL Server SET ROWCOUNT + JS offset,
  // MySQL LIMIT/OFFSET), and the information_schema introspection below picks a dialect-appropriate
  // system-schema filter. (Identifier quoting — e.g. MySQL backticks — for the studio TableTab is
  // handled separately in the studio.)
  const SQL_TYPES = new Set(['postgres', 'microsoft-sql', 'mysql']);
  const PG_SYS = "schema_name not in ('pg_catalog','information_schema') and schema_name not like 'pg\\_%'";
  const MSSQL_SYS = "schema_name not in ('sys','INFORMATION_SCHEMA','guest','db_owner','db_accessadmin','db_securityadmin','db_ddladmin','db_backupoperator','db_datareader','db_datawriter','db_denydatareader','db_denydatawriter')";
  const MYSQL_SYS = "schema_name not in ('information_schema','mysql','performance_schema','sys')";

  app.get('/api/query/connectors', GUARD, async () => {
    const all = await deps.connectors.list();
    return all.filter((c) => c.enabled && c.type && SQL_TYPES.has(c.type)).map((c) => ({ id: c.id, name: c.name, type: c.type }));
  });

  // A SQL Server connector with a blank database lands in the login's default database, usually
  // `master`. Its information_schema only covers that one database. So for that case the explorer
  // lists databases first, then reads each one's information_schema by its three-part name.
  const MSSQL_DBS = "select name from sys.databases where database_id > 4 and state_desc = 'ONLINE' and has_dbaccess(name) = 1 order by 1";
  /** Bracket-quote a SQL Server database name. Doubling `]` keeps the whole name inside the brackets. */
  const mssqlDb = (name: string): string => `[${name.replace(/]/g, ']]')}]`;

  /** Reads the optional `?database=` param. Only a SQL Server connector can name one. */
  function databaseParam(req: { query: unknown }, type: string | null): { prefix: string } | { error: string } {
    const raw = (req.query as { database?: unknown } | undefined)?.database;
    if (raw === undefined || raw === '') return { prefix: '' };
    if (typeof raw !== 'string') return { error: 'invalid database name' };
    if (type !== 'microsoft-sql') return { error: 'only a SQL Server connector can name a database' };
    return { prefix: `${mssqlDb(raw)}.` };
  }

  // Returns the databases to show under a connector, or null when the tree should go straight to
  // schemas: every non-SQL-Server connector, and a SQL Server connector that names a database.
  app.get('/api/query/connectors/:id/databases', GUARD, async (req, reply) => {
    const { id } = req.params as { id: string };
    const c = await deps.connectors.get(id);
    if (!c || !c.enabled) { reply.code(404); return { error: 'connector not found' }; }
    if (c.type !== 'microsoft-sql') return { databases: null };
    try {
      if ((await deps.connectors.databaseOf(id)).trim()) return { databases: null };
      const { rows } = await deps.runConnectorSql({ connectorId: id, sql: MSSQL_DBS });
      return { databases: rows.map((r) => String(Object.values(r)[0])) };
    } catch (e) { reply.code(400); return { error: (e as Error).message }; }
  });

  app.get('/api/query/connectors/:id/schemas', GUARD, async (req, reply) => {
    const { id } = req.params as { id: string };
    const c = await deps.connectors.get(id);
    if (!c || !c.enabled) { reply.code(404); return { error: 'connector not found' }; }
    const db = databaseParam(req, c.type);
    if ('error' in db) { reply.code(400); return { error: db.error }; }
    try {
      const sysFilter = c.type === 'microsoft-sql' ? MSSQL_SYS : c.type === 'mysql' ? MYSQL_SYS : PG_SYS;
      const { rows } = await deps.runConnectorSql({ connectorId: id,
        sql: `select schema_name from ${db.prefix}information_schema.schemata where ${sysFilter} order by 1` });
      // Read the single selected column positionally: MySQL's information_schema returns the column
      // UPPERCASE (`SCHEMA_NAME`), while Postgres/SQL Server return `schema_name` — a positional read
      // is dialect-agnostic (each query selects exactly one column).
      return rows.map((r) => String(Object.values(r)[0]));
    } catch (e) { reply.code(400); return { error: (e as Error).message }; }
  });

  app.get('/api/query/connectors/:id/schemas/:schema/tables', GUARD, async (req, reply) => {
    const { id, schema } = req.params as { id: string; schema: string };
    const c = await deps.connectors.get(id);
    if (!c || !c.enabled) { reply.code(404); return { error: 'connector not found' }; }
    // Validate the schema as a bare identifier before interpolating: quote-doubling alone is
    // defeatable under MySQL backslash-escaping. Keep the quote-double as defense-in-depth.
    if (!/^[A-Za-z0-9_]+$/.test(schema)) { reply.code(400); return { error: 'invalid schema name' }; }
    const safeSchema = schema.replace(/'/g, "''");
    const db = databaseParam(req, c.type);
    if ('error' in db) { reply.code(400); return { error: db.error }; }
    try {
      const { rows } = await deps.runConnectorSql({ connectorId: id,
        sql: `select table_name from ${db.prefix}information_schema.tables where table_schema = '${safeSchema}' order by 1` });
      // Positional read — MySQL returns `TABLE_NAME` (uppercase), Postgres/SQL Server `table_name`.
      return rows.map((r) => String(Object.values(r)[0]));
    } catch (e) { reply.code(400); return { error: (e as Error).message }; }
  });

  app.post('/api/query/param-options', GUARD, async (req, reply) => {
    const body = z.object({ connectorId: z.string().min(1), optionsSql: z.string().min(1) }).safeParse(req.body);
    if (!body.success) { reply.code(400); return { error: body.error.message }; }
    try { validateSelectSqlForSave(body.data.optionsSql); } catch (e) { reply.code(400); return { error: (e as Error).message }; }
    const c = await deps.connectors.get(body.data.connectorId);
    if (!c || !c.enabled) { reply.code(404); return { error: 'connector not found' }; }
    try {
      const { rows } = await deps.runConnectorSql({ connectorId: body.data.connectorId, sql: body.data.optionsSql });
      return rows.slice(0, ROW_CAP).map((r) => Object.values(r)[0]);
    } catch (e) { reply.code(400); return { error: (e as Error).message }; }
  });

  // ---- Pack datasets ----
  // Datasets a content pack defines. Each is a real warehouse table, `dataset.<name>`, so the Query
  // page browses one through the warehouse connector like any table. These routes add what the table
  // itself cannot say: who owns it, when it was built, and whether its last build failed.
  app.get('/api/query/warehouse-datasets', GUARD, async () => (deps.warehouseDatasets ? deps.warehouseDatasets.list() : []));

  const unknownDataset = (e: unknown): boolean => e instanceof Error && e.message.startsWith('no dataset named ');

  app.post('/api/query/warehouse-datasets/:name/rebuild', MANAGE, async (req, reply) => {
    const { name } = req.params as { name: string };
    if (!deps.warehouseDatasets) { reply.code(404); return { error: 'dataset not found' }; }
    try {
      const result = await deps.warehouseDatasets.rebuild(name);
      await recordAudit(ctx, req, { action: 'dataset.rebuild', entityType: 'dataset', entityId: name, before: null, after: null, metadata: { ...result } });
      return result;
    } catch (e) {
      if (unknownDataset(e)) { reply.code(404); return { error: 'dataset not found' }; }
      throw e;
    }
  });

  app.delete('/api/query/warehouse-datasets/:name', MANAGE, async (req, reply) => {
    const { name } = req.params as { name: string };
    if (!deps.warehouseDatasets) { reply.code(404); return { error: 'dataset not found' }; }
    try {
      await deps.warehouseDatasets.remove(name);
      await recordAudit(ctx, req, { action: 'dataset.delete', entityType: 'dataset', entityId: name, before: null, after: null });
      return { ok: true };
    } catch (e) {
      if (unknownDataset(e)) { reply.code(404); return { error: 'dataset not found' }; }
      throw e;
    }
  });

  // ---- Groups for the Connectors and Datasets branches ----
  // Custom Queries has its own group routes above. These serve the other two branches with one
  // mechanism: a group is a name in a branch, and an item sits in one group or in none.
  const groupKind = (raw: string): 'connector' | 'dataset' | null => (raw === 'connector' || raw === 'dataset' ? raw : null);
  const cleanName = (raw: string): string | null => { try { return explorerGroupName(raw); } catch { return null; } };

  app.get('/api/query/groups/:kind', GUARD, async (req, reply) => {
    const kind = groupKind((req.params as { kind: string }).kind);
    if (!kind) { reply.code(404); return { error: 'unknown branch' }; }
    if (!deps.explorerGroups) return { groups: [], items: {} };
    const [groups, items] = await Promise.all([deps.explorerGroups.listGroups(kind), deps.explorerGroups.itemGroups(kind)]);
    return { groups, items };
  });

  app.post('/api/query/groups/:kind', MANAGE, async (req, reply) => {
    const kind = groupKind((req.params as { kind: string }).kind);
    const name = cleanName(String((req.body as { name?: unknown } | null)?.name ?? ''));
    if (!kind || !deps.explorerGroups) { reply.code(404); return { error: 'unknown branch' }; }
    if (!name) { reply.code(400); return { error: 'a group needs a name of at most 200 characters' }; }
    try {
      await deps.explorerGroups.createGroup(kind, name);
    } catch (e) {
      if (e instanceof Error && e.message === 'name already exists') { reply.code(409); return { error: 'name already exists' }; }
      throw e;
    }
    await recordAudit(ctx, req, { action: 'explorerGroup.create', entityType: 'explorerGroup', entityId: `${kind}:${name}`, before: null, after: { kind, name } });
    return { ok: true };
  });

  // `to` null removes the group and keeps its items, in no group.
  const RenameGroupBody = z.object({ from: z.string().min(1).max(200), to: z.string().max(200).nullable() });
  app.post('/api/query/groups/:kind/rename', MANAGE, async (req, reply) => {
    const kind = groupKind((req.params as { kind: string }).kind);
    if (!kind || !deps.explorerGroups) { reply.code(404); return { error: 'unknown branch' }; }
    const parsed = RenameGroupBody.safeParse(req.body);
    if (!parsed.success) { reply.code(400); return { error: parsed.error.message }; }
    const to = parsed.data.to === null ? null : cleanName(parsed.data.to);
    if (parsed.data.to !== null && !to) { reply.code(400); return { error: 'a group needs a name of at most 200 characters' }; }
    if (to !== null && to !== parsed.data.from && (await deps.explorerGroups.listGroups(kind)).includes(to)) {
      reply.code(409); return { error: 'name already exists' };
    }
    const moved = await deps.explorerGroups.renameGroup(kind, parsed.data.from, to);
    await recordAudit(ctx, req, {
      action: to === null ? 'explorerGroup.delete' : 'explorerGroup.rename', entityType: 'explorerGroup', entityId: `${kind}:${parsed.data.from}`,
      before: { kind, name: parsed.data.from }, after: to === null ? null : { kind, name: to }, metadata: { moved },
    });
    return { moved };
  });

  const ItemGroupBody = z.object({ itemId: z.string().min(1).max(400), group: z.string().max(200).nullable() });
  app.put('/api/query/groups/:kind/items', MANAGE, async (req, reply) => {
    const kind = groupKind((req.params as { kind: string }).kind);
    if (!kind || !deps.explorerGroups) { reply.code(404); return { error: 'unknown branch' }; }
    const parsed = ItemGroupBody.safeParse(req.body);
    if (!parsed.success) { reply.code(400); return { error: parsed.error.message }; }
    const group = parsed.data.group === null || parsed.data.group.trim() === '' ? null : cleanName(parsed.data.group);
    await deps.explorerGroups.setItemGroup(kind, parsed.data.itemId, group);
    await recordAudit(ctx, req, { action: 'explorerGroup.move', entityType: 'explorerGroup', entityId: `${kind}:${parsed.data.itemId}`, before: null, after: null, metadata: { group } });
    return { ok: true };
  });

  // ---- Datasets ----
  app.get('/api/query/datasets', GUARD, async () => {
    const all = await deps.datasets.list();
    return all.map((d) => ({ id: d.id, name: d.name, rowCount: d.rowCount }));
  });

  app.get('/api/query/datasets/:name', GUARD, async (req, reply) => {
    const { name } = req.params as { name: string };
    const d = await deps.datasets.getByName(decodeURIComponent(name));
    if (!d) { reply.code(404); return { error: 'dataset not found' }; }
    // Stored-rows is the v1 default path (fully covered). A *published* dataset is materialized to an
    // internal DB table (`d.publishedTable`), but `runConnectorSql` targets external connectors only —
    // there is no clean/correct internal-DB SQL path via the services wired here, so we do NOT attempt an
    // unsafe internal query. We fall back to the dataset's stored snapshot columns/rows. A live read of the
    // published table is deferred until a dedicated internal-SQL runner is available (see report note).
    return { columns: d.columns, rows: d.rows, rowCount: (d.rows as unknown[]).length };
  });
}
