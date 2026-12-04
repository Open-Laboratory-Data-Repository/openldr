import { describe, it, expect, beforeEach, vi } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerQueryRoutes, type QueryRouteDeps } from './query-routes';
import { QueryDatasetRuleError } from '@openldr/bootstrap';

// recordAudit reads ctx.audit.record (and ctx.logger.error on failure) — provide a vi.fn() stub.
const auditRecord = vi.fn(async () => {});
function fakeCtx(): any {
  return { logger: console, audit: { record: auditRecord } };
}

// Minimal in-memory fakes.
function makeDeps(): QueryRouteDeps {
  const store = new Map<string, any>();
  const groups = new Map<string, { id: string; name: string }>();
  return {
    customQueries: {
      async create(q) { store.set(q.id, { ...q }); },
      async get(id) { return store.get(id) ?? null; },
      async getByName(name) { return [...store.values()].find((q) => q.name === name) ?? null; },
      async list() { return [...store.values()]; },
      async update(id, patch) { store.set(id, { ...store.get(id), ...patch }); },
      async setGroup(id, groupId) { store.set(id, { ...store.get(id), groupId }); },
      async remove(id) { store.delete(id); },
    },
    customQueryGroups: {
      async list() { return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name)); },
      async get(id) { return groups.get(id) ?? null; },
      async getByName(name) { return [...groups.values()].find((g) => g.name === name) ?? null; },
      async create(g) { groups.set(g.id, { ...g }); },
      async rename(id, name) { groups.set(id, { id, name }); },
      async remove(id) {
        groups.delete(id);
        for (const [k, q] of store) if (q.groupId === id) store.set(k, { ...q, groupId: null });
      },
    },
    connectors: {
      async list() { return [{ id: 'c1', name: 'PG', type: 'postgres', enabled: true } as any]; },
      async get(id) { return id === 'c1' ? ({ id, name: 'PG', type: 'postgres', enabled: true } as any) : null; },
      async databaseOf() { return ''; },
    },
    datasets: { async list() { return []; }, async getByName() { return null; } },
    runConnectorSql: async ({ sql }) => ({ columns: [{ key: 'n', label: 'n' }], rows: [{ n: 1 }], sql } as any),
  };
}

async function build(deps = makeDeps(), capabilities: string[] = ['query.run', 'query.manage']): Promise<FastifyInstance> {
  const app = Fastify();
  // Inject an authenticated actor with the analyst role.
  app.addHook('preHandler', async (req) => { (req as any).user = { sub: 'u1', roles: ['data_analyst'], capabilities }; });
  registerQueryRoutes(app, fakeCtx(), deps);
  await app.ready();
  return app;
}

// demo.4 item 13: anyone with query.run could rename, move or delete any saved query. Changing a
// saved query now needs query.manage; running, saving a new one, copying and export stay open.
describe('saved queries need query.manage to change', () => {
  it('lets query.run alone create, read, export and add by import, and refuses every change', async () => {
    const deps = makeDeps();
    const manager = await build(deps);
    const runner = await build(deps, ['query.run']);
    const made = await runner.inject({ method: 'POST', url: '/api/custom-queries', payload: { name: 'Mine', connectorId: 'c1', sql: 'select 1', params: [] } });
    expect(made.statusCode).toBe(200);
    const id = made.json().id as string;
    const group = (await manager.inject({ method: 'POST', url: '/api/custom-query-groups', payload: { name: 'G' } })).json().id as string;
    expect((await runner.inject({ method: 'GET', url: `/api/custom-queries/${id}` })).statusCode).toBe(200);
    const exported = await runner.inject({ method: 'POST', url: '/api/custom-queries/export', payload: { ids: [id] } });
    expect(exported.statusCode).toBe(200);
    const file = exported.json();
    const changes = [
      { method: 'PUT', url: `/api/custom-queries/${id}`, payload: { name: 'Renamed' } },
      { method: 'DELETE', url: `/api/custom-queries/${id}` },
      { method: 'PUT', url: `/api/custom-queries/${id}/group`, payload: { groupId: group } },
      { method: 'POST', url: '/api/custom-query-groups', payload: { name: 'H' } },
      { method: 'PUT', url: `/api/custom-query-groups/${group}`, payload: { name: 'G2' } },
      { method: 'DELETE', url: `/api/custom-query-groups/${group}` },
      { method: 'POST', url: '/api/custom-queries/import', payload: { file, replace: true } },
    ] as const;
    for (const c of changes) {
      const res = await runner.inject(c as never);
      expect(res.statusCode, `${c.method} ${c.url}`).toBe(403);
    }
    expect((await deps.customQueries.get(id))?.name).toBe('Mine');
    expect((await runner.inject({ method: 'POST', url: '/api/custom-queries/import', payload: { file } })).statusCode).toBe(200);
    // An add-only import makes the queries, but no group (Codex review C13-R1).
    const grouped = { ...file, queries: [{ ...file.queries[0], name: 'Imported', group: 'Made by import' }] };
    expect((await runner.inject({ method: 'POST', url: '/api/custom-queries/import', payload: { file: grouped, connectorName: 'PG' } })).statusCode).toBe(200);
    expect((await deps.customQueryGroups.list()).map((g) => g.name)).toEqual(['G']);
    expect((await deps.customQueries.getByName('Imported'))?.groupId ?? null).toBeNull();
    expect((await manager.inject({ method: 'PUT', url: `/api/custom-queries/${id}`, payload: { name: 'Renamed' } })).statusCode).toBe(200);
  });
});

describe('custom-queries CRUD', () => {
  let app: FastifyInstance;
  beforeEach(async () => { auditRecord.mockClear(); app = await build(); });

  it('creates and lists a custom query', async () => {
    const create = await app.inject({ method: 'POST', url: '/api/custom-queries',
      payload: { name: 'Q1', connectorId: 'c1', sql: 'select 1', params: [] } });
    expect(create.statusCode).toBe(200);
    const id = create.json().id;
    const list = await app.inject({ method: 'GET', url: '/api/custom-queries' });
    expect(list.json().map((q: any) => q.id)).toContain(id);
    // The create is audited.
    expect(auditRecord).toHaveBeenCalledWith(expect.objectContaining({ action: 'customQuery.create', entityId: id }));
  });

  it('rejects a create with a duplicate name', async () => {
    await app.inject({ method: 'POST', url: '/api/custom-queries', payload: { name: 'Dup', connectorId: 'c1', sql: 'select 1', params: [] } });
    const dup = await app.inject({ method: 'POST', url: '/api/custom-queries', payload: { name: 'Dup', connectorId: 'c1', sql: 'select 1', params: [] } });
    expect(dup.statusCode).toBe(409);
  });

  it('rejects a create with an invalid body', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/custom-queries', payload: { connectorId: 'c1', sql: 'select 1' } });
    expect(res.statusCode).toBe(400);
  });

  it('rejects a PUT rename onto another query\'s name with 409', async () => {
    await app.inject({ method: 'POST', url: '/api/custom-queries', payload: { name: 'A', connectorId: 'c1', sql: 'select 1', params: [] } });
    const created = await app.inject({ method: 'POST', url: '/api/custom-queries', payload: { name: 'B', connectorId: 'c1', sql: 'select 1', params: [] } });
    const bId = created.json().id;
    const res = await app.inject({ method: 'PUT', url: `/api/custom-queries/${bId}`, payload: { name: 'A' } });
    expect(res.statusCode).toBe(409);
  });

  it('returns 404 on a PUT to a missing id', async () => {
    const res = await app.inject({ method: 'PUT', url: '/api/custom-queries/nope', payload: { name: 'X' } });
    expect(res.statusCode).toBe(404);
  });

  it('rejects a PUT with an invalid body', async () => {
    const created = await app.inject({ method: 'POST', url: '/api/custom-queries', payload: { name: 'C', connectorId: 'c1', sql: 'select 1', params: [] } });
    const id = created.json().id;
    const res = await app.inject({ method: 'PUT', url: `/api/custom-queries/${id}`, payload: { name: 123 } });
    expect(res.statusCode).toBe(400);
  });
});

describe('POST /api/query/run', () => {
  it('runs a read-only select and returns columns/rows/rowCount/ms', async () => {
    const app = await build();
    const res = await app.inject({ method: 'POST', url: '/api/query/run',
      payload: { connectorId: 'c1', sql: 'select 1 as n' } });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.columns).toEqual([{ key: 'n', label: 'n' }]);
    expect(body.rowCount).toBe(1);
    expect(typeof body.ms).toBe('number');
  });

  it('rejects a non-select statement', async () => {
    const app = await build();
    const res = await app.inject({ method: 'POST', url: '/api/query/run',
      payload: { connectorId: 'c1', sql: 'delete from t' } });
    expect(res.statusCode).toBe(400);
  });

  it('returns a total (count) only when a limit is supplied', async () => {
    const app = await build();
    const paged = await app.inject({ method: 'POST', url: '/api/query/run',
      payload: { connectorId: 'c1', sql: 'select 1 as n', limit: 50, offset: 0 } });
    expect(paged.json().total).toBe(1);
    const unpaged = await app.inject({ method: 'POST', url: '/api/query/run',
      payload: { connectorId: 'c1', sql: 'select 1 as n' } });
    expect(unpaged.json().total).toBeUndefined();
  });

  it('skips the total (count) for a microsoft-sql connector — no derived-table count query', async () => {
    const deps = makeDeps();
    deps.connectors.get = (async (id: string) => (id === 'c1' ? { id, name: 'MS', type: 'microsoft-sql', enabled: true } : null)) as any;
    const calls: string[] = [];
    deps.runConnectorSql = (async ({ sql }: { sql: string }) => { calls.push(sql); return { columns: [{ key: 'n', label: 'n' }], rows: [{ n: 1 }] }; }) as any;
    const app = await build(deps);
    const paged = await app.inject({ method: 'POST', url: '/api/query/run',
      payload: { connectorId: 'c1', sql: 'select 1 as n', limit: 50, offset: 0 } });
    expect(paged.json().total).toBeUndefined();
    // The count(*) derived-table query (invalid T-SQL for ORDER BY queries) must not be issued.
    expect(calls.some((s) => /count\(\*\)/i.test(s))).toBe(false);
  });

  // R29: a trailing line comment in the person's SQL must not swallow the end of the count wrapper.
  it('a query that ends in a line comment gives a count whose added text starts on a new line', async () => {
    for (const type of ['postgres', 'mysql']) {
      const deps = makeDeps();
      deps.connectors.get = (async (id: string) => (id === 'c1' ? { id, name: 'C', type, enabled: true } : null)) as any;
      const calls: string[] = [];
      deps.runConnectorSql = (async ({ sql }: { sql: string }) => { calls.push(sql); return { columns: [{ key: 'n', label: 'n' }], rows: [{ n: 1 }] }; }) as any;
      const app = await build(deps);
      const res = await app.inject({ method: 'POST', url: '/api/query/run',
        payload: { connectorId: 'c1', sql: 'select 1 as n -- note', limit: 50, offset: 0 } });
      expect(res.statusCode).toBe(200);
      expect(calls).toEqual(['select 1 as n -- note', 'select count(*) as _n from (select 1 as n -- note\n) as _q']);
    }
  });

  it('substitutes declared params before running', async () => {
    const deps = makeDeps();
    let seen = '';
    deps.runConnectorSql = async ({ sql }) => { seen = sql; return { columns: [], rows: [] }; };
    const app = await build(deps);
    await app.inject({ method: 'POST', url: '/api/query/run', payload: {
      connectorId: 'c1', sql: 'select * from t where f = {{param.facility}}',
      params: [{ id: 'facility', label: 'Facility', type: 'select', required: false }],
      values: { facility: 'Ndola' },
    } });
    expect(seen).toContain("f = 'Ndola'");
  });

  it('fills params for the connector dialect: a MySQL value ending in a backslash stays one literal', async () => {
    const backslash = String.fromCharCode(92);
    const params = [{ id: 'a', label: 'A', type: 'text', required: false }, { id: 'b', label: 'B', type: 'text', required: false }];
    const sql = 'select * from t where a = {{param.a}} and b = {{param.b}}';
    for (const [type, filled] of [
      ['mysql', `select * from t where a = 'x${backslash}${backslash}' and b = 'y'`],
      ['postgres', `select * from t where a = 'x${backslash}' and b = 'y'`],
    ] as const) {
      const deps = makeDeps();
      deps.connectors.get = (async (id: string) => (id === 'c1' ? { id, name: 'DB', type, enabled: true } : null)) as any;
      let seen = '';
      deps.runConnectorSql = async ({ sql: s }) => { seen = s; return { columns: [], rows: [] }; };
      const app = await build(deps);
      const res = await app.inject({ method: 'POST', url: '/api/query/run', payload: {
        connectorId: 'c1', sql, params, values: { a: `x${backslash}`, b: 'y' },
      } });
      expect(res.statusCode).toBe(200);
      expect(seen).toBe(filled);
    }
  });

  it('refuses a param token inside quotes with a 400 that says how to fix it', async () => {
    const deps = makeDeps();
    let ran = false;
    deps.runConnectorSql = async () => { ran = true; return { columns: [], rows: [] }; };
    const app = await build(deps);
    const res = await app.inject({ method: 'POST', url: '/api/query/run', payload: {
      connectorId: 'c1', sql: "select * from t where f = '{{param.facility}}'",
      params: [{ id: 'facility', label: 'Facility', type: 'text', required: false }],
      values: { facility: 'SECRETVALUE' },
    } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('a {{param.facility}} sits inside quotes, a comment or a quoted name: remove the quotes; the value is quoted for you');
    expect(ran).toBe(false);
  });

  it('returns 200 when an optional date range is left out, binding from and to to empty strings', async () => {
    const deps = makeDeps();
    let seen = '';
    deps.runConnectorSql = async ({ sql }) => { seen = sql; return { columns: [], rows: [] }; };
    const app = await build(deps);
    const res = await app.inject({ method: 'POST', url: '/api/query/run', payload: {
      connectorId: 'c1', sql: "select * from t where ({{param.from}} = '' or d >= {{param.from}}) and ({{param.to}} = '' or d <= {{param.to}})",
      params: [{ id: 'period', label: 'Period', type: 'daterange', required: false }],
      values: {},
    } });
    expect(res.statusCode).toBe(200);
    expect(seen).toContain("('' = '' or d >= '') and ('' = '' or d <= '')");
  });

  it('returns 200 when an optional param is left out, binding it to an empty string', async () => {
    const deps = makeDeps();
    let seen = '';
    deps.runConnectorSql = async ({ sql }) => { seen = sql; return { columns: [], rows: [] }; };
    const app = await build(deps);
    const res = await app.inject({ method: 'POST', url: '/api/query/run', payload: {
      connectorId: 'c1', sql: "select * from t where ({{param.facility}} = '' or f = {{param.facility}})",
      params: [{ id: 'facility', label: 'Facility', type: 'text', required: false }],
      values: {},
    } });
    expect(res.statusCode).toBe(200);
    expect(seen).toContain("('' = '' or f = '')");
  });

  it('delegates pagination to runConnectorSql via the inner sql plus rowCap/offset', async () => {
    const deps = makeDeps();
    const calls: { connectorId: string; sql: string; rowCap?: number; offset?: number }[] = [];
    deps.runConnectorSql = async (input) => { calls.push(input); return { columns: [{ key: 'n', label: 'n' }], rows: [{ n: 1 }] }; };
    const app = await build(deps);
    const res = await app.inject({ method: 'POST', url: '/api/query/run',
      payload: { connectorId: 'c1', sql: 'select 1 as n', limit: 50, offset: 10 } });
    expect(res.statusCode).toBe(200);
    // The first call is the paginated run: the raw inner sql (no manual limit/offset wrapper),
    // with pagination expressed via rowCap/offset for runConnectorSql to apply per-dialect.
    expect(calls[0]).toEqual({ connectorId: 'c1', sql: 'select 1 as n', rowCap: 50, offset: 10 });
  });

  it('rejects a connector that is missing or disabled', async () => {
    const app = await build();
    const res = await app.inject({ method: 'POST', url: '/api/query/run',
      payload: { connectorId: 'nope', sql: 'select 1' } });
    expect(res.statusCode).toBe(404);
  });

  it('caps returned rows at ROW_CAP even when no limit is supplied', async () => {
    const deps = makeDeps();
    deps.runConnectorSql = async () => ({ columns: [{ key: 'n', label: 'n' }], rows: Array.from({ length: 1500 }, (_, i) => ({ n: i })) });
    const app = await build(deps);
    const res = await app.inject({ method: 'POST', url: '/api/query/run',
      payload: { connectorId: 'c1', sql: 'select n from big_table' } });
    expect(res.statusCode).toBe(200);
    expect(res.json().rowCount).toBe(1000);
  });
});

describe('introspection', () => {
  it('lists sql-typed connectors', async () => {
    const app = await build();
    const res = await app.inject({ method: 'GET', url: '/api/query/connectors' });
    expect(res.json()).toEqual([{ id: 'c1', name: 'PG', type: 'postgres' }]);
  });

  it('lists postgres and microsoft-sql connectors, excluding non-SQL types', async () => {
    // Both Postgres and SQL Server are dialect-aware end to end (run + introspection); a non-SQL
    // dhis2 connector is still excluded.
    const deps = makeDeps();
    deps.connectors.list = async () => [
      { id: 'c1', name: 'PG', type: 'postgres', enabled: true } as any,
      { id: 'c2', name: 'SQLSvr', type: 'microsoft-sql', enabled: true } as any,
      { id: 'c3', name: 'DHIS2', type: 'dhis2', enabled: true } as any,
    ];
    const app = await build(deps);
    const res = await app.inject({ method: 'GET', url: '/api/query/connectors' });
    expect(res.json()).toEqual([
      { id: 'c1', name: 'PG', type: 'postgres' },
      { id: 'c2', name: 'SQLSvr', type: 'microsoft-sql' },
    ]);
  });

  it('issues the MSSQL system-schema filter for a microsoft-sql connector', async () => {
    const deps = makeDeps();
    deps.connectors.get = async (id) => (id === 'c2' ? ({ id, name: 'SQLSvr', type: 'microsoft-sql', enabled: true } as any) : null);
    let seenSql = '';
    deps.runConnectorSql = async ({ sql }) => { seenSql = sql; return { columns: [], rows: [] }; };
    const app = await build(deps);
    const res = await app.inject({ method: 'GET', url: '/api/query/connectors/c2/schemas' });
    expect(res.statusCode).toBe(200);
    expect(seenSql).toContain("'sys'");
    expect(seenSql).not.toContain('pg_catalog');
  });

  it('lists mysql connectors alongside postgres and microsoft-sql', async () => {
    const deps = makeDeps();
    deps.connectors.list = async () => [
      { id: 'c1', name: 'PG', type: 'postgres', enabled: true } as any,
      { id: 'c2', name: 'SQLSvr', type: 'microsoft-sql', enabled: true } as any,
      { id: 'c3', name: 'MyDB', type: 'mysql', enabled: true } as any,
    ];
    const app = await build(deps);
    const res = await app.inject({ method: 'GET', url: '/api/query/connectors' });
    expect(res.json()).toEqual([
      { id: 'c1', name: 'PG', type: 'postgres' },
      { id: 'c2', name: 'SQLSvr', type: 'microsoft-sql' },
      { id: 'c3', name: 'MyDB', type: 'mysql' },
    ]);
  });

  it('issues the MySQL system-schema filter for a mysql connector', async () => {
    const deps = makeDeps();
    deps.connectors.get = async (id) => (id === 'c3' ? ({ id, name: 'MyDB', type: 'mysql', enabled: true } as any) : null);
    let capturedSql = '';
    deps.runConnectorSql = async ({ sql }) => { capturedSql = sql; return { columns: [], rows: [] }; };
    const app = await build(deps);
    const res = await app.inject({ method: 'GET', url: '/api/query/connectors/c3/schemas' });
    expect(res.statusCode).toBe(200);
    expect(capturedSql).toContain('not in (');
    expect(capturedSql).toContain("'information_schema'");
    expect(capturedSql).toContain("'mysql'");
    expect(capturedSql).toContain("'performance_schema'");
    expect(capturedSql).toContain("'sys'");
    expect(capturedSql).not.toContain('pg_catalog');
  });

  it('reads MySQL uppercase information_schema keys (SCHEMA_NAME/TABLE_NAME) positionally', async () => {
    // MySQL's information_schema returns the column UPPERCASE, unlike Postgres/SQL Server. The
    // handler must read the single selected column positionally, not by a lowercase `schema_name`
    // key (which would yield ["undefined"]).
    const deps = makeDeps();
    deps.connectors.get = async (id) => (id === 'c3' ? ({ id, name: 'MyDB', type: 'mysql', enabled: true } as any) : null);
    deps.runConnectorSql = async ({ sql }) =>
      sql.includes('information_schema.tables')
        ? { columns: [], rows: [{ TABLE_NAME: 'patients' }, { TABLE_NAME: 'observations' }] } as any
        : { columns: [], rows: [{ SCHEMA_NAME: 'openldr_target' }] } as any;
    const app = await build(deps);
    const schemas = await app.inject({ method: 'GET', url: '/api/query/connectors/c3/schemas' });
    expect(schemas.json()).toEqual(['openldr_target']);
    const tables = await app.inject({ method: 'GET', url: '/api/query/connectors/c3/schemas/openldr_target/tables' });
    expect(tables.json()).toEqual(['patients', 'observations']);
  });

  it('issues the Postgres system-schema filter for a postgres connector', async () => {
    const deps = makeDeps();
    let seenSql = '';
    deps.runConnectorSql = async ({ sql }) => { seenSql = sql; return { columns: [], rows: [] }; };
    const app = await build(deps);
    const res = await app.inject({ method: 'GET', url: '/api/query/connectors/c1/schemas' });
    expect(res.statusCode).toBe(200);
    expect(seenSql).toContain('pg_catalog');
    expect(seenSql).not.toContain("'sys'");
  });

  it('rejects a schema name that is not a bare identifier', async () => {
    const deps = makeDeps();
    let ran = false;
    deps.runConnectorSql = async () => { ran = true; return { columns: [], rows: [] }; };
    const app = await build(deps);
    const res = await app.inject({ method: 'GET',
      url: `/api/query/connectors/c1/schemas/${encodeURIComponent("public'; drop")}/tables` });
    expect(res.statusCode).toBe(400);
    expect(ran).toBe(false);
  });

  it('maps a runConnectorSql failure in introspection to a 400', async () => {
    const deps = makeDeps();
    deps.runConnectorSql = async () => { throw new Error('connection refused'); };
    const app = await build(deps);
    const res = await app.inject({ method: 'GET', url: '/api/query/connectors/c1/schemas/public/tables' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toContain('connection refused');
  });

  it('lists tables for a connector schema via information_schema', async () => {
    const deps = makeDeps();
    deps.runConnectorSql = async ({ sql }) => {
      expect(sql.toLowerCase()).toContain('information_schema.tables');
      return { columns: [], rows: [{ table_name: 'products' }, { table_name: 'orders' }] };
    };
    const app = await build(deps);
    const res = await app.inject({ method: 'GET', url: '/api/query/connectors/c1/schemas/public/tables' });
    expect(res.json()).toEqual(['products', 'orders']);
  });

  it('returns distinct options for a select param', async () => {
    const deps = makeDeps();
    deps.runConnectorSql = async () => ({ columns: [], rows: [{ v: 'A' }, { v: 'B' }] });
    const app = await build(deps);
    const res = await app.inject({ method: 'POST', url: '/api/query/param-options',
      payload: { connectorId: 'c1', optionsSql: 'select distinct v from t' } });
    expect(res.json()).toEqual(['A', 'B']);
  });
});

describe('datasets', () => {
  it('lists datasets', async () => {
    const deps = makeDeps();
    deps.datasets.list = async () => [{ id: 'd1', name: 'AMR Ndola', rowCount: 2, publishedTable: null }];
    const app = await build(deps);
    const res = await app.inject({ method: 'GET', url: '/api/query/datasets' });
    expect(res.json()).toEqual([{ id: 'd1', name: 'AMR Ndola', rowCount: 2 }]);
  });

  it('returns stored rows for an unpublished dataset', async () => {
    const deps = makeDeps();
    deps.datasets.getByName = async () => ({ name: 'AMR Ndola',
      columns: [{ key: 'org', label: 'org' }], rows: [{ org: 'E. coli' }], publishedTable: null });
    const app = await build(deps);
    const res = await app.inject({ method: 'GET', url: '/api/query/datasets/AMR%20Ndola' });
    expect(res.json().rows).toEqual([{ org: 'E. coli' }]);
  });
});

describe('SQL Server continuation pages', () => {
  it.each([0, 1, 2, 3])('returns at most two rows and detects continuation among %s rows', async (length) => {
    const deps = makeDeps();
    deps.connectors.get = async (id) => ({ id, name: 'MS', type: 'microsoft-sql', enabled: true });
    const source = Array.from({ length }, (_, n) => ({ id: n + 1 }));
    const runner = vi.fn(async ({ offset = 0, rowCap = 1000 }: { offset?: number; rowCap?: number }) =>
      ({ columns: [{ key: 'id', label: 'id' }], rows: source.slice(offset, offset + rowCap) }));
    deps.runConnectorSql = runner;
    const app = await build(deps);
    const res = await app.inject({ method: 'POST', url: '/api/query/run',
      payload: { connectorId: 'c1', sql: 'select id from sample order by id', limit: 2, offset: 0 } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ rows: source.slice(0, 2), rowCount: Math.min(length, 2), hasMore: length > 2 });
    expect(res.json()).not.toHaveProperty('total');
    expect(runner).toHaveBeenCalledTimes(1);
    expect(runner).toHaveBeenCalledWith(expect.objectContaining({ rowCap: 3, offset: 0 }));
    await app.close();
  });

  it('keeps the lookahead row for the next page and ends an exact multiple', async () => {
    const deps = makeDeps();
    deps.connectors.get = async (id) => ({ id, name: 'MS', type: 'microsoft-sql', enabled: true });
    const source = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
    deps.runConnectorSql = async ({ offset = 0, rowCap = 1000 }) =>
      ({ columns: [], rows: source.slice(offset, offset + rowCap) });
    const app = await build(deps);
    const first = await app.inject({ method: 'POST', url: '/api/query/run', payload:
      { connectorId: 'c1', sql: 'select id from sample order by id', limit: 2, offset: 0 } });
    const second = await app.inject({ method: 'POST', url: '/api/query/run', payload:
      { connectorId: 'c1', sql: 'select id from sample order by id', limit: 2, offset: 2 } });
    expect(first.json()).toMatchObject({ rows: [{ id: 1 }, { id: 2 }], hasMore: true });
    expect(second.json()).toMatchObject({ rows: [{ id: 3 }, { id: 4 }], hasMore: false });
    await app.close();
  });

  it('uses one lookahead beyond the public cap without exposing it', async () => {
    const deps = makeDeps();
    deps.connectors.get = async (id) => ({ id, name: 'MS', type: 'microsoft-sql', enabled: true });
    const runner = vi.fn(async () => ({ columns: [], rows: Array.from({ length: 1001 }, (_, id) => ({ id })) }));
    deps.runConnectorSql = runner;
    const app = await build(deps);
    const res = await app.inject({ method: 'POST', url: '/api/query/run', payload:
      { connectorId: 'c1', sql: 'select id from sample order by id', limit: 1000 } });
    expect(res.json()).toMatchObject({ rowCount: 1000, hasMore: true });
    expect(res.json().rows).toHaveLength(1000);
    expect(runner).toHaveBeenCalledWith(expect.objectContaining({ rowCap: 1001 }));
    await app.close();
  });
});

describe('custom query export and import', () => {
  let app: FastifyInstance;
  let deps: QueryRouteDeps;
  const file = (queries: { name: string; sql: string }[]) => ({
    format: 'openldr.custom-queries', version: 1, exportedAt: '2026-01-01T00:00:00.000Z',
    queries: queries.map((q) => ({ ...q, params: [] })),
  });
  beforeEach(async () => { auditRecord.mockClear(); deps = makeDeps(); app = await build(deps); });

  it('exports queries sorted by name, without ids or connector', async () => {
    await deps.customQueries.create({ id: 'a', name: 'Zed', connectorId: 'c1', sql: 'select 2', params: [] });
    await deps.customQueries.create({ id: 'b', name: 'Alpha', connectorId: 'c1', sql: 'select 1', params: [] });
    const res = await app.inject({ method: 'POST', url: '/api/custom-queries/export', payload: {} });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.format).toBe('openldr.custom-queries');
    expect(body.queries).toEqual([
      { name: 'Alpha', sql: 'select 1', params: [] },
      { name: 'Zed', sql: 'select 2', params: [] },
    ]);
  });

  it('exports only the requested ids', async () => {
    await deps.customQueries.create({ id: 'a', name: 'Zed', connectorId: 'c1', sql: 'select 2', params: [] });
    await deps.customQueries.create({ id: 'b', name: 'Alpha', connectorId: 'c1', sql: 'select 1', params: [] });
    const res = await app.inject({ method: 'POST', url: '/api/custom-queries/export', payload: { ids: ['a'] } });
    expect(res.json().queries.map((q: any) => q.name)).toEqual(['Zed']);
  });

  it('creates on import, then skips, then replaces, auditing each write', async () => {
    const first = await app.inject({ method: 'POST', url: '/api/custom-queries/import',
      payload: { file: file([{ name: 'Q1', sql: 'select 1' }]), connectorName: 'PG' } });
    expect(first.statusCode).toBe(200);
    expect(first.json().results).toEqual([expect.objectContaining({ name: 'Q1', outcome: 'created' })]);
    const id = first.json().results[0].id;
    expect(auditRecord).toHaveBeenCalledTimes(1);
    expect(auditRecord).toHaveBeenCalledWith(expect.objectContaining({
      action: 'customQuery.create', entityId: id, before: null, after: expect.objectContaining({ id, sql: 'select 1' }),
    }));

    auditRecord.mockClear();
    const second = await app.inject({ method: 'POST', url: '/api/custom-queries/import',
      payload: { file: file([{ name: 'Q1', sql: 'select 2' }]), connectorName: 'PG' } });
    expect(second.json().results[0].outcome).toBe('skipped');
    expect(auditRecord).not.toHaveBeenCalled();

    const third = await app.inject({ method: 'POST', url: '/api/custom-queries/import',
      payload: { file: file([{ name: 'Q1', sql: 'select 2' }]), connectorName: 'PG', replace: true } });
    expect(third.json().results[0].outcome).toBe('replaced');
    expect(auditRecord).toHaveBeenCalledTimes(1);
    expect(auditRecord).toHaveBeenCalledWith(expect.objectContaining({
      action: 'customQuery.update', entityId: id,
      before: expect.objectContaining({ sql: 'select 1' }), after: expect.objectContaining({ sql: 'select 2' }),
    }));
  });

  it('returns 400 naming the query for a non-select, and writes nothing', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/custom-queries/import',
      payload: { file: file([{ name: 'Good', sql: 'select 1' }, { name: 'Bad', sql: 'delete from t' }]), connectorName: 'PG' } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toContain('Bad');
    expect(await deps.customQueries.list()).toEqual([]);
    expect(auditRecord).not.toHaveBeenCalled();
  });

  it('returns 400 for a file in the wrong format', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/custom-queries/import', payload: { file: { hello: 1 } } });
    expect(res.statusCode).toBe(400);
  });

  it('refuses export and import without query.run', async () => {
    const bare = Fastify();
    bare.addHook('preHandler', async (req) => { (req as any).user = { sub: 'u2', roles: [], capabilities: [] }; });
    registerQueryRoutes(bare, fakeCtx(), makeDeps());
    await bare.ready();
    const ex = await bare.inject({ method: 'POST', url: '/api/custom-queries/export', payload: {} });
    const im = await bare.inject({ method: 'POST', url: '/api/custom-queries/import', payload: { file: file([]) } });
    expect(ex.statusCode).toBe(403);
    expect(im.statusCode).toBe(403);
  });
});

describe('custom query groups', () => {
  beforeEach(() => auditRecord.mockClear());

  async function makeQuery(app: FastifyInstance, name: string): Promise<string> {
    const res = await app.inject({ method: 'POST', url: '/api/custom-queries', payload: { name, connectorId: 'c1', sql: 'select 1', params: [] } });
    return res.json().id;
  }

  it('creates, lists, renames and rejects a duplicate name', async () => {
    const app = await build();
    const a = await app.inject({ method: 'POST', url: '/api/custom-query-groups', payload: { name: 'TB' } });
    expect(a.statusCode).toBe(200);
    const id = a.json().id as string;
    expect(id).toMatch(/^cqg_/);
    const dup = await app.inject({ method: 'POST', url: '/api/custom-query-groups', payload: { name: 'TB' } });
    expect(dup.statusCode).toBe(409);
    expect((await app.inject({ method: 'POST', url: '/api/custom-query-groups', payload: { name: '  ' } })).statusCode).toBe(400);

    await app.inject({ method: 'POST', url: '/api/custom-query-groups', payload: { name: 'Viral load' } });
    const clash = await app.inject({ method: 'PUT', url: `/api/custom-query-groups/${id}`, payload: { name: 'Viral load' } });
    expect(clash.statusCode).toBe(409);
    const ren = await app.inject({ method: 'PUT', url: `/api/custom-query-groups/${id}`, payload: { name: 'Tuberculosis' } });
    expect(ren.statusCode).toBe(200);
    const list = await app.inject({ method: 'GET', url: '/api/custom-query-groups' });
    expect(list.json()).toEqual([{ id, name: 'Tuberculosis' }, expect.objectContaining({ name: 'Viral load' })]);
    expect((await app.inject({ method: 'PUT', url: '/api/custom-query-groups/nope', payload: { name: 'X' } })).statusCode).toBe(404);
    expect(auditRecord).toHaveBeenCalledWith(expect.objectContaining({ action: 'customQueryGroup.update', entityId: id }));
  });

  it('moves a query into a group and out again, and refuses an unknown group', async () => {
    const app = await build();
    const qid = await makeQuery(app, 'TB LAM');
    const gid = (await app.inject({ method: 'POST', url: '/api/custom-query-groups', payload: { name: 'TB' } })).json().id;

    expect((await app.inject({ method: 'PUT', url: `/api/custom-queries/${qid}/group`, payload: { groupId: gid } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/api/custom-queries/${qid}` })).json().groupId).toBe(gid);

    expect((await app.inject({ method: 'PUT', url: `/api/custom-queries/${qid}/group`, payload: { groupId: 'cqg_nope' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: '/api/custom-queries/nope/group', payload: { groupId: gid } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'PUT', url: `/api/custom-queries/${qid}/group`, payload: {} })).statusCode).toBe(400);

    expect((await app.inject({ method: 'PUT', url: `/api/custom-queries/${qid}/group`, payload: { groupId: null } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/api/custom-queries/${qid}` })).json().groupId).toBeNull();
  });

  it('deleting a group keeps its queries, ungrouped', async () => {
    const app = await build();
    const qid = await makeQuery(app, 'TB LAM');
    const gid = (await app.inject({ method: 'POST', url: '/api/custom-query-groups', payload: { name: 'TB' } })).json().id;
    await app.inject({ method: 'PUT', url: `/api/custom-queries/${qid}/group`, payload: { groupId: gid } });

    expect((await app.inject({ method: 'DELETE', url: `/api/custom-query-groups/${gid}` })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/custom-query-groups' })).json()).toEqual([]);
    const q = (await app.inject({ method: 'GET', url: `/api/custom-queries/${qid}` })).json();
    expect(q.name).toBe('TB LAM');
    expect(q.groupId).toBeNull();
    expect(auditRecord).toHaveBeenCalledWith(expect.objectContaining({ action: 'customQueryGroup.delete', entityId: gid }));
  });
});

describe('SQL Server database level', () => {
  function mssqlDeps(database: string) {
    const deps = makeDeps();
    deps.connectors.get = async (id) => (id === 'c2' ? ({ id, name: 'SQLSvr', type: 'microsoft-sql', enabled: true } as any) : null);
    deps.connectors.databaseOf = async () => database;
    const seen: string[] = [];
    deps.runConnectorSql = async ({ sql }) => {
      seen.push(sql);
      return { columns: [], rows: [{ name: 'OpenLDRData' }, { name: 'OpenLDRDict' }] };
    };
    return { deps, seen };
  }

  it('lists the databases the login can open when the connector names none', async () => {
    const { deps, seen } = mssqlDeps('');
    const app = await build(deps);
    const res = await app.inject({ method: 'GET', url: '/api/query/connectors/c2/databases' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ databases: ['OpenLDRData', 'OpenLDRDict'] });
    expect(seen[0]).toContain('sys.databases');
    expect(seen[0]).toContain('database_id > 4');
    expect(seen[0]).toContain('has_dbaccess(name) = 1');
  });

  it('returns null when the connector names a database, so the tree keeps its old shape', async () => {
    const { deps, seen } = mssqlDeps('OpenLDRData');
    const app = await build(deps);
    const res = await app.inject({ method: 'GET', url: '/api/query/connectors/c2/databases' });
    expect(res.json()).toEqual({ databases: null });
    expect(seen).toEqual([]);
  });

  it('returns null for a postgres connector without reading its config', async () => {
    const deps = makeDeps();
    let read = false;
    deps.connectors.databaseOf = async () => { read = true; return ''; };
    const app = await build(deps);
    const res = await app.inject({ method: 'GET', url: '/api/query/connectors/c1/databases' });
    expect(res.json()).toEqual({ databases: null });
    expect(read).toBe(false);
  });

  it('reads schemas and tables from the named database by its three-part name', async () => {
    const { deps, seen } = mssqlDeps('');
    const app = await build(deps);
    await app.inject({ method: 'GET', url: '/api/query/connectors/c2/schemas?database=OpenLDRData' });
    await app.inject({ method: 'GET', url: '/api/query/connectors/c2/schemas/dbo/tables?database=OpenLDRDict' });
    expect(seen[0]).toContain('from [OpenLDRData].information_schema.schemata');
    expect(seen[1]).toContain('from [OpenLDRDict].information_schema.tables');
  });

  it('keeps a database name with a closing bracket inside its brackets', async () => {
    const { deps, seen } = mssqlDeps('');
    const app = await build(deps);
    await app.inject({ method: 'GET', url: `/api/query/connectors/c2/schemas?database=${encodeURIComponent('a]b')}` });
    expect(seen[0]).toContain('from [a]]b].information_schema.schemata');
  });

  it('refuses a database name on a postgres connector', async () => {
    const deps = makeDeps();
    let ran = false;
    deps.runConnectorSql = async () => { ran = true; return { columns: [], rows: [] }; };
    const app = await build(deps);
    const res = await app.inject({ method: 'GET', url: '/api/query/connectors/c1/schemas?database=other' });
    expect(res.statusCode).toBe(400);
    expect(ran).toBe(false);
  });
});

describe('pack datasets on the Query page', () => {
  const ROWS = [
    { name: 'zm_request_times', ownerPack: 'reports-zm', sourceQueryId: null, group: 'reports-zm', rowCount: 4239703, builtAt: '2026-11-19T11:00:00.000Z', buildMs: 28000, lastError: null, stale: false, connectorId: 'c1' },
    { name: 'zm_broken', ownerPack: 'reports-zm', sourceQueryId: null, group: null, rowCount: null, builtAt: null, buildMs: null, lastError: 'relation "nope" does not exist', stale: true, connectorId: 'c1' },
  ];
  function withDatasets() {
    const calls: string[] = [];
    const deps = makeDeps();
    deps.warehouseDatasets = {
      list: async () => ROWS,
      rebuild: async (name) => { calls.push(`rebuild ${name}`); if (name === 'nope') throw new Error('no dataset named nope'); return { name, ok: true, rows: 7, ms: 12 }; },
      remove: async (name) => { calls.push(`remove ${name}`); if (name === 'nope') throw new Error('no dataset named nope'); },
    };
    return { deps, calls };
  }

  it('lists_them_for_anyone_who_can_run_queries', async () => {
    const { deps } = withDatasets();
    const app = await build(deps, ['query.run']);
    const res = await app.inject({ method: 'GET', url: '/api/query/warehouse-datasets' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(ROWS);
  });

  it('answers_an_empty_list_where_the_context_has_none', async () => {
    const app = await build(makeDeps(), ['query.run']);
    expect((await app.inject({ method: 'GET', url: '/api/query/warehouse-datasets' })).json()).toEqual([]);
  });

  it('rebuild_and_delete_need_query_manage', async () => {
    const { deps, calls } = withDatasets();
    const app = await build(deps, ['query.run']);
    expect((await app.inject({ method: 'POST', url: '/api/query/warehouse-datasets/zm_request_times/rebuild' })).statusCode).toBe(403);
    expect((await app.inject({ method: 'DELETE', url: '/api/query/warehouse-datasets/zm_request_times' })).statusCode).toBe(403);
    expect(calls).toEqual([]);
  });

  it('rebuilds_one_and_audits_it', async () => {
    auditRecord.mockClear();
    const { deps, calls } = withDatasets();
    const app = await build(deps);
    const res = await app.inject({ method: 'POST', url: '/api/query/warehouse-datasets/zm_request_times/rebuild' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ name: 'zm_request_times', ok: true, rows: 7, ms: 12 });
    expect(calls).toEqual(['rebuild zm_request_times']);
    expect((auditRecord.mock.calls as unknown[][]).map((c) => c[0])).toEqual([expect.objectContaining({ action: 'dataset.rebuild', entityType: 'dataset', entityId: 'zm_request_times' })]);
  });

  it('deletes_one_and_audits_it', async () => {
    auditRecord.mockClear();
    const { deps, calls } = withDatasets();
    const app = await build(deps);
    expect((await app.inject({ method: 'DELETE', url: '/api/query/warehouse-datasets/zm_request_times' })).statusCode).toBe(200);
    expect(calls).toEqual(['remove zm_request_times']);
    expect((auditRecord.mock.calls as unknown[][]).map((c) => c[0])).toEqual([expect.objectContaining({ action: 'dataset.delete', entityType: 'dataset', entityId: 'zm_request_times' })]);
  });

  it('an_unknown_dataset_is_a_404_with_no_audit', async () => {
    auditRecord.mockClear();
    const { deps } = withDatasets();
    const app = await build(deps);
    expect((await app.inject({ method: 'POST', url: '/api/query/warehouse-datasets/nope/rebuild' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: '/api/query/warehouse-datasets/nope' })).statusCode).toBe(404);
    expect(auditRecord).not.toHaveBeenCalled();
  });
});

describe('groups for the Connectors and Datasets branches', () => {
  function withGroups() {
    const calls: string[] = [];
    const groups: Record<string, string[]> = { connector: ['Country systems'], dataset: ['reports-zm'] };
    const deps = makeDeps();
    deps.explorerGroups = {
      listGroups: async (kind) => groups[kind],
      itemGroups: async (kind): Promise<Record<string, string | null>> => (kind === 'dataset' ? { abc: 'reports-zm', abd: null } : {}),
      createGroup: async (kind, name) => { if (groups[kind].includes(name)) throw new Error('name already exists'); calls.push(`create ${kind} ${name}`); },
      renameGroup: async (kind, from, to) => { calls.push(`rename ${kind} ${from} ${to}`); return 2; },
      setItemGroup: async (kind, itemId, group) => { calls.push(`move ${kind} ${itemId} ${group}`); },
    };
    return { deps, calls };
  }
  const actions = () => (auditRecord.mock.calls as unknown[][]).map((c) => (c[0] as { action: string }).action);

  it('lists_a_branchs_groups_and_where_each_item_sits', async () => {
    const { deps } = withGroups();
    const app = await build(deps, ['query.run']);
    expect((await app.inject({ method: 'GET', url: '/api/query/groups/dataset' })).json()).toEqual({ groups: ['reports-zm'], items: { abc: 'reports-zm', abd: null } });
    expect((await app.inject({ method: 'GET', url: '/api/query/groups/connector' })).json()).toEqual({ groups: ['Country systems'], items: {} });
    expect((await app.inject({ method: 'GET', url: '/api/query/groups/queries' })).statusCode).toBe(404);
  });

  it('makes_an_empty_group_trimmed_and_refuses_a_name_in_use_or_a_blank_one', async () => {
    auditRecord.mockClear();
    const { deps, calls } = withGroups();
    const app = await build(deps);
    expect((await app.inject({ method: 'POST', url: '/api/query/groups/connector', payload: { name: '  Labs  ' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/api/query/groups/connector', payload: { name: 'Country systems' } })).statusCode).toBe(409);
    expect((await app.inject({ method: 'POST', url: '/api/query/groups/connector', payload: { name: '   ' } })).statusCode).toBe(400);
    expect(calls).toEqual(['create connector Labs']);
    expect(actions()).toEqual(['explorerGroup.create']);
  });

  it('renames_a_group_removes_one_and_refuses_a_name_another_group_has', async () => {
    auditRecord.mockClear();
    const { deps, calls } = withGroups();
    const app = await build(deps);
    expect((await app.inject({ method: 'POST', url: '/api/query/groups/dataset/rename', payload: { from: 'reports-zm', to: 'Viral load' } })).json()).toEqual({ moved: 2 });
    expect((await app.inject({ method: 'POST', url: '/api/query/groups/dataset/rename', payload: { from: 'reports-zm', to: null } })).json()).toEqual({ moved: 2 });
    expect((await app.inject({ method: 'POST', url: '/api/query/groups/dataset/rename', payload: { from: 'other', to: 'reports-zm' } })).statusCode).toBe(409);
    expect(calls).toEqual(['rename dataset reports-zm Viral load', 'rename dataset reports-zm null']);
    expect(actions()).toEqual(['explorerGroup.rename', 'explorerGroup.delete']);
  });

  it('moves_an_item_to_a_group_or_to_none', async () => {
    auditRecord.mockClear();
    const { deps, calls } = withGroups();
    const app = await build(deps);
    expect((await app.inject({ method: 'PUT', url: '/api/query/groups/connector/items', payload: { itemId: 'c1', group: 'Country systems' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PUT', url: '/api/query/groups/connector/items', payload: { itemId: 'c1', group: null } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PUT', url: '/api/query/groups/connector/items', payload: { group: 'x' } })).statusCode).toBe(400);
    expect(calls).toEqual(['move connector c1 Country systems', 'move connector c1 null']);
    expect(actions()).toEqual(['explorerGroup.move', 'explorerGroup.move']);
  });

  it('every_change_needs_query_manage', async () => {
    const { deps, calls } = withGroups();
    const app = await build(deps, ['query.run']);
    expect((await app.inject({ method: 'POST', url: '/api/query/groups/dataset', payload: { name: 'x' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/query/groups/dataset/rename', payload: { from: 'a', to: 'b' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'PUT', url: '/api/query/groups/dataset/items', payload: { itemId: 'abc', group: 'x' } })).statusCode).toBe(403);
    expect(calls).toEqual([]);
  });
});

describe('save a custom query as a dataset (Task 4)', () => {
  function withQueryDatasets(opts: { refusal?: string | null; saveError?: Error; followError?: Error; removeError?: Error; afterRefusal?: () => Promise<void> } = {}) {
    const deps = makeDeps();
    const calls: string[] = [];
    const owned = new Map<string, string>();
    const locks = new Map<string, Promise<unknown>>();
    deps.queryDatasets = {
      async guard(queryId, fn) {
        const before = locks.get(queryId) ?? Promise.resolve();
        const run = before.then(fn, fn);
        locks.set(queryId, run.then(() => undefined, () => undefined));
        return run;
      },
      async states(queries) {
        return new Map(queries.map((q) => [q.id, { dataset: owned.get(q.id) ?? null, refusal: (opts.refusal ?? null) as never }]));
      },
      async refusal() { if (opts.afterRefusal) await opts.afterRefusal(); return (opts.refusal ?? null) as never; },
      async save(queryId, sql, name) {
        calls.push(`save ${queryId} ${sql} ${name}`);
        if (opts.saveError) throw opts.saveError;
        owned.set(queryId, `q_${name}`);
        return { name: `q_${name}`, ok: true, rows: 3, ms: 9 };
      },
      async follow(queryId, sql, params) { calls.push(`follow ${queryId} ${sql} ${params.length}`); if (opts.followError) throw opts.followError; },
      async remove(queryId) { calls.push(`remove ${queryId}`); if (opts.removeError) throw opts.removeError; owned.delete(queryId); },
    };
    return { deps, calls };
  }
  async function made(app: FastifyInstance): Promise<string> {
    return (await app.inject({ method: 'POST', url: '/api/custom-queries', payload: { name: 'Orders', connectorId: 'c1', sql: 'select 1', params: [] } })).json().id as string;
  }

  it('saves_a_query_as_a_dataset_and_audits_it', async () => {
    const { deps, calls } = withQueryDatasets();
    const app = await build(deps);
    const id = await made(app);
    auditRecord.mockClear();
    const res = await app.inject({ method: 'POST', url: `/api/custom-queries/${id}/dataset`, payload: { name: 'orders' } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ name: 'q_orders', ok: true, rows: 3, ms: 9 });
    expect(calls).toEqual([`save ${id} select 1 orders`]);
    expect(auditRecord).toHaveBeenCalledWith(expect.objectContaining({ action: 'dataset.createFromQuery', entityType: 'dataset', entityId: 'q_orders' }));
  });

  it('answers_404_for_an_unknown_query_and_403_without_query_manage', async () => {
    const { deps } = withQueryDatasets();
    expect((await (await build(deps)).inject({ method: 'POST', url: '/api/custom-queries/nope/dataset', payload: { name: 'x_y' } })).statusCode).toBe(404);
    const id = await made(await build(deps));
    expect((await (await build(deps, ['query.run'])).inject({ method: 'POST', url: `/api/custom-queries/${id}/dataset`, payload: { name: 'x_y' } })).statusCode).toBe(403);
  });

  it('refuses_a_query_that_may_not_become_a_dataset_with_its_reason_and_saves_nothing', async () => {
    const { deps, calls } = withQueryDatasets({ refusal: 'parameters' });
    const app = await build(deps);
    const id = await made(app);
    const res = await app.inject({ method: 'POST', url: `/api/custom-queries/${id}/dataset`, payload: { name: 'orders' } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ reason: 'parameters' });
    expect(calls).toEqual([]);
  });

  it('maps_a_taken_name_to_409_a_bad_name_to_400_name_and_bad_sql_to_400_sql', async () => {
    for (const [err, status, reason] of [
      [new Error('dataset q_orders belongs to reports-zm'), 409, undefined],
      [new Error('query cq_1 already has the dataset q_old'), 409, undefined],
      [new Error('dataset name must be 3 to 48 lower case letters, digits or single underscores, starting with a letter: q_Bad'), 400, 'name'],
      [new QueryDatasetRuleError('dataset q_orders: only SELECT statements are allowed'), 400, 'sql'],
    ] as const) {
      const { deps } = withQueryDatasets({ saveError: err });
      const app = await build(deps);
      const id = await made(app);
      const res = await app.inject({ method: 'POST', url: `/api/custom-queries/${id}/dataset`, payload: { name: 'orders' } });
      expect(res.statusCode, err.message).toBe(status);
      expect(res.json().error, err.message).toBe(err.message);
      if (reason) expect(res.json().reason).toBe(reason);
    }
  });

  it('lists_each_querys_dataset_and_refusal', async () => {
    const { deps } = withQueryDatasets({ refusal: 'connector' });
    const app = await build(deps);
    const id = await made(app);
    const row = (await app.inject({ method: 'GET', url: '/api/custom-queries' })).json().find((q: any) => q.id === id);
    expect(row).toMatchObject({ dataset: null, datasetRefusal: 'connector' });
  });

  it('an_edit_that_breaks_the_dataset_rules_is_refused_and_the_query_keeps_its_sql', async () => {
    const { deps, calls } = withQueryDatasets({ followError: new QueryDatasetRuleError('dataset q_orders: a query with parameters cannot be a dataset') });
    const app = await build(deps);
    const id = await made(app);
    const res = await app.inject({ method: 'PUT', url: `/api/custom-queries/${id}`, payload: { sql: 'select 2', params: [{ id: 'from', type: 'daterange', label: 'From', required: true }] } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ reason: 'dataset' });
    expect((await deps.customQueries.get(id))?.sql).toBe('select 1');
    expect(calls).toEqual([`follow ${id} select 2 1`]);
  });

  it('a_query_with_a_dataset_cannot_move_to_another_connector_and_one_without_can', async () => {
    const { deps, calls } = withQueryDatasets();
    deps.connectors.get = async (id: string) => ({ id, name: id, type: 'postgres', enabled: true } as any);
    const app = await build(deps);
    const id = await made(app);
    expect((await app.inject({ method: 'POST', url: `/api/custom-queries/${id}/dataset`, payload: { name: 'orders' } })).statusCode).toBe(200);
    calls.length = 0;
    const res = await app.inject({ method: 'PUT', url: `/api/custom-queries/${id}`, payload: { connectorId: 'c2' } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ reason: 'dataset' });
    expect((await deps.customQueries.get(id))?.connectorId).toBe('c1');
    expect(calls).toEqual([]);
    const other = (await app.inject({ method: 'POST', url: '/api/custom-queries', payload: { name: 'Plain', connectorId: 'c1', sql: 'select 1', params: [] } })).json().id as string;
    expect((await app.inject({ method: 'PUT', url: `/api/custom-queries/${other}`, payload: { connectorId: 'c2' } })).statusCode).toBe(200);
    expect((await deps.customQueries.get(other))?.connectorId).toBe('c2');
  });

  it('a_dataset_save_and_a_connector_move_on_one_query_cannot_both_succeed', async () => {
    let release: () => void = () => {};
    let paused: () => void = () => {};
    const atEligibility = new Promise<void>((r) => { paused = r; });
    let hold = true;
    const { deps } = withQueryDatasets({ afterRefusal: async () => { if (hold) { hold = false; paused(); await new Promise<void>((go) => { release = go; }); } } });
    deps.connectors.get = async (id: string) => ({ id, name: id, type: 'postgres', enabled: true } as any);
    const app = await build(deps);
    const id = await made(app);
    // POST is held after its eligibility check; PUT moves the query meanwhile.
    const posting = app.inject({ method: 'POST', url: `/api/custom-queries/${id}/dataset`, payload: { name: 'review' } });
    await atEligibility;
    const putting = app.inject({ method: 'PUT', url: `/api/custom-queries/${id}`, payload: { connectorId: 'c2' } });
    await new Promise((r) => setTimeout(r, 20));
    release();
    const [post, put] = await Promise.all([posting, putting]);
    expect([post.statusCode, put.statusCode].sort()).toEqual([200, 400]);
    const row = (await app.inject({ method: 'GET', url: '/api/custom-queries' })).json().find((q: any) => q.id === id);
    expect(row.dataset === null || row.connectorId === 'c1').toBe(true);
  });

  it('an_import_replace_that_breaks_the_dataset_is_refused_keeps_the_sql_and_is_not_audited', async () => {
    const { deps, calls } = withQueryDatasets({ followError: new QueryDatasetRuleError('dataset q_orders: a query with parameters cannot be a dataset') });
    deps.connectors.list = async () => [{ id: 'c1', name: 'Target Warehouse (Postgres)', type: 'postgres', enabled: true } as any];
    const app = await build(deps);
    const id = await made(app);
    auditRecord.mockClear();
    const file = { format: 'openldr.custom-queries', version: 1, exportedAt: '2026-01-01T00:00:00Z', queries: [{ name: 'Orders', sql: 'select 2', params: [] }] };
    const res = await app.inject({ method: 'POST', url: '/api/custom-queries/import', payload: { file, replace: true } });
    expect(res.statusCode).toBe(200);
    expect(res.json().results).toEqual([{ name: 'Orders', outcome: 'refused', id, reason: 'dataset q_orders: a query with parameters cannot be a dataset' }]);
    expect((await deps.customQueries.get(id))?.sql).toBe('select 1');
    expect(calls).toEqual([`follow ${id} select 2 0`]);
    expect(auditRecord).not.toHaveBeenCalled();
  });

  it('a_name_only_edit_follows_with_the_existing_sql_and_saves', async () => {
    const { deps, calls } = withQueryDatasets();
    const app = await build(deps);
    const id = await made(app);
    expect((await app.inject({ method: 'PUT', url: `/api/custom-queries/${id}`, payload: { name: 'Renamed' } })).statusCode).toBe(200);
    expect(calls).toEqual([`follow ${id} select 1 0`]);
  });

  it('deleting_a_query_removes_its_dataset_first_and_a_refused_drop_keeps_the_query', async () => {
    const ok = withQueryDatasets();
    const app = await build(ok.deps);
    const id = await made(app);
    expect((await app.inject({ method: 'DELETE', url: `/api/custom-queries/${id}` })).statusCode).toBe(200);
    expect(ok.calls).toEqual([`remove ${id}`]);
    expect(await ok.deps.customQueries.get(id)).toBeNull();
    const refused = withQueryDatasets({ removeError: new Error('cannot drop table dataset.q_orders because other objects depend on it') });
    const app2 = await build(refused.deps);
    const id2 = await made(app2);
    const res = await app2.inject({ method: 'DELETE', url: `/api/custom-queries/${id2}` });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain('depend');
    expect(await refused.deps.customQueries.get(id2)).not.toBeNull();
  });
});
