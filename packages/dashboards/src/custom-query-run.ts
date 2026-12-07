import type { CustomQueryParam, CustomQueryStore } from '@openldr/db';
import type { CustomQueryParam as DashboardCustomQueryParam } from './custom-query';
import { validateSelectSql, validateSelectSqlForSave, type SqlDialect } from './sql-runner';
import { assertTokensInPlainSql, quotedTokenRefusal, sqlLiteral } from './template';

// Shape check for injection-safety only (YYYY-MM-DD); the DB enforces calendar validity.
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const PARAM_TOKEN = /\{\{\s*param\.([a-zA-Z0-9_]+)\s*\}\}/g;

/** The sentence `runStoredQuery` throws when the query's connector has no SQL dialect. The
 *  connector runner throws the same words, followed by the type. */
const UNSUPPORTED_CONNECTOR = 'unsupported connector type';
// Shape check for injection-safety only; the DB enforces calendar validity.
function assertDate(v: unknown): string {
  if (typeof v !== 'string' || !ISO_DATE.test(v)) throw new Error(`invalid date: ${String(v)}`);
  return v;
}

/** Replace {{param.x}} tokens in `sql` using declared params + supplied values.
 *  - daterange param `p` provides {{param.from}} and {{param.to}} (value: { from, to }); a blank
 *    side of an optional range is ''.
 *  - text/select provide {{param.<id>}} as a quoted string literal; an unset optional one is ''.
 *    A number goes in as a quoted string too, and only when it is finite.
 *  Before any value goes in, every token must sit in plain SQL, read by `dialect`. With a
 *  dialect, a string value is quoted for that engine (on mysql its backslashes are doubled).
 *  With none (no engine known), the token check passes when one engine reads the token as plain
 *  SQL, and a backslash is left as it is; that form is not the guard for a run.
 *  Read-only substitution only. It does not check the SQL; the caller checks the result
 *  (`prepareSelect`). */
export function substituteParams(
  sql: string, params: DashboardCustomQueryParam[], values: Record<string, unknown>, dialect?: SqlDialect,
): string {
  const quoted = (v: string, id: string) => sqlLiteral(v, `{{param.${id}}}`, dialect);
  const replacements = new Map<string, string>();
  for (const p of params) {
    const v = values[p.id];
    if (p.type === 'daterange') {
      const dr = (v ?? {}) as { from?: unknown; to?: unknown };
      // A side is blank when it is missing or '' (a date box the user cleared). Same rule as a
      // text param: a blank optional side binds to '', a blank required side is an error.
      const blank = (x: unknown) => x == null || x === '';
      if (p.required && (blank(dr.from) || blank(dr.to))) throw new Error(`required parameter: ${p.id}`);
      replacements.set('from', quoted(blank(dr.from) ? '' : assertDate(dr.from), 'from'));
      replacements.set('to', quoted(blank(dr.to) ? '' : assertDate(dr.to), 'to'));
    } else {
      if (p.required && (v == null || v === '')) throw new Error(`required parameter: ${p.id}`);
      if (typeof v === 'number' && !Number.isFinite(v)) throw new Error(`the value for {{param.${p.id}}} is not a finite number`);
      // A blank optional param binds to '' so the SQL can read it as "no filter". Callers such as
      // the Query page send nothing for an untouched box.
      replacements.set(p.id, quoted(v == null ? '' : String(v), p.id));
    }
  }
  assertTokensInPlainSql(sql, PARAM_TOKEN, (id) => quotedTokenRefusal(`{{param.${id}}}`), dialect);
  return sql.replace(PARAM_TOKEN, (_m, key: string) => {
    const r = replacements.get(key);
    if (r === undefined) throw new Error(`unbound parameter: ${key}`);
    return r;
  });
}

const ROW_CAP = 1000;

export class StoredQueryRowLimitError extends Error {
  readonly statusCode = 422;
  constructor(readonly queryId: string) {
    super(`Stored query exceeds the ${ROW_CAP} row limit. Narrow the report filters or date range. No export was generated.`);
    this.name = 'StoredQueryRowLimitError';
  }
}

export interface RunStoredQueryDeps {
  customQueries: Pick<CustomQueryStore, 'get'>;
  /** The SQL dialect of a connector, or null when its type has none. */
  connectorDialect(connectorId: string): Promise<SqlDialect | null>;
  runConnectorSql(input: { connectorId: string; sql: string; rowCap?: number; offset?: number }): Promise<{ columns: { key: string; label: string }[]; rows: Record<string, unknown>[] }>;
}

/** Substitute {{param.*}} then enforce SELECT-only. Returns the safe inner SQL. Throws on bad param/SQL.
 *  With a dialect the fill and the check read the SQL as that engine does. Without one the check
 *  is the save-time check, which is only right when the SQL then goes to the connector runner,
 *  which checks again with the connector's dialect. */
export function prepareSelect(
  sql: string, params: CustomQueryParam[], values: Record<string, unknown>, dialect?: SqlDialect,
): string {
  const inner = params.length ? substituteParams(sql, params, values, dialect) : sql;
  if (dialect) validateSelectSql(inner, dialect);
  else validateSelectSqlForSave(inner);
  return inner;
}

/** Load a stored custom query by id, run it (SELECT-only, row-capped) against its connector. The
 *  values are filled for the connector's dialect. */
export async function runStoredQuery(
  deps: RunStoredQueryDeps, queryId: string, values: Record<string, unknown>,
): Promise<{ columns: { key: string; label: string }[]; rows: Record<string, unknown>[] }> {
  const rec = await deps.customQueries.get(queryId);
  if (!rec) throw new Error(`custom query not found: ${queryId}`);
  const dialect = await deps.connectorDialect(rec.connectorId);
  if (!dialect) throw new Error(UNSUPPORTED_CONNECTOR);
  // runConnectorSql checks the SQL again with the connector's dialect.
  const inner = prepareSelect(rec.sql, rec.params, values, dialect).replace(/;\s*$/, '');
  // Read one extra row to distinguish a complete boundary result from truncation.
  const result = await deps.runConnectorSql({ connectorId: rec.connectorId, sql: inner, rowCap: ROW_CAP + 1 });
  if (result.rows.length > ROW_CAP) throw new StoredQueryRowLimitError(queryId);
  return result;
}

export interface QueryPageDeps {
  /** The connector, or null when there is none with this id. */
  connector(connectorId: string): Promise<{ type: string | null; enabled: boolean } | null>;
  /** The SQL dialect of a connector type, or null when it has none. */
  dialectFor(type: string): SqlDialect | null;
  runConnectorSql: RunStoredQueryDeps['runConnectorSql'];
}

export interface QueryPageInput {
  connectorId: string;
  sql: string;
  params?: DashboardCustomQueryParam[];
  values?: Record<string, unknown>;
  /** Rows to return, at most 1000. Given, the result is a page: it carries a total, or on SQL
   *  Server whether more rows follow. Left out, the first 1000 rows come back with neither. */
  limit?: number;
  offset?: number;
}

export type QueryPageResult =
  | {
    ok: true; columns: { key: string; label: string }[]; rows: Record<string, unknown>[]; rowCount: number; ms: number;
    total?: number; hasMore?: boolean;
  }
  | { ok: false; status: 400 | 404; error: string };

/** One read-only page of a query on its connector: the Query page's run (POST /api/query/run) and
 *  `openldr query run`. The values are filled for the connector's dialect and the SQL is checked as
 *  SELECT-only. The page is clamped to 1000 rows. */
export async function runQueryPage(deps: QueryPageDeps, input: QueryPageInput): Promise<QueryPageResult> {
  const c = await deps.connector(input.connectorId);
  if (!c || !c.enabled) return { ok: false, status: 404, error: 'connector not found or disabled' };
  let inner: string;
  try {
    // Filled for the connector's engine. A type with no dialect is filled with none, and the
    // connector runner then refuses it.
    const dialect = (c.type ? deps.dialectFor(c.type) : null) ?? undefined;
    inner = prepareSelect(input.sql, (input.params ?? []) as never, input.values ?? {}, dialect);
  } catch (e) { return { ok: false, status: 400, error: (e as Error).message }; }
  // Always wrapped with a limit, so an unbounded select never streams every row into memory. The
  // connector runner adds the engine's own limit and offset clause.
  inner = inner.replace(/;\s*$/, '');
  const cap = Math.min(input.limit ?? ROW_CAP, ROW_CAP);
  // One extra row when a SQL Server page cannot carry a count. It only says whether more follow.
  const probeNext = input.limit !== undefined && c.type === 'microsoft-sql';
  try {
    const started = Date.now();
    const { columns, rows } = await deps.runConnectorSql({ connectorId: input.connectorId, sql: inner, rowCap: cap + (probeNext ? 1 : 0), offset: input.offset ?? 0 });
    const capped = rows.slice(0, cap);
    // The total costs a second query, so only a paged run asks for it. SQL Server is skipped: the
    // count wraps the SQL in a derived table, which T-SQL refuses when it ends in ORDER BY.
    let total: number | undefined;
    if (input.limit !== undefined && c.type !== 'microsoft-sql') {
      // The line feed ends a trailing `-- comment` in the SQL before the wrapper's end.
      const cnt = await deps.runConnectorSql({ connectorId: input.connectorId, sql: `select count(*) as _n from (${inner}\n) as _q` });
      total = Number(Object.values(cnt.rows[0] ?? {})[0] ?? capped.length);
    }
    return {
      ok: true, columns, rows: capped, rowCount: capped.length, ms: Date.now() - started,
      ...(total !== undefined ? { total } : {}), ...(probeNext ? { hasMore: rows.length > cap } : {}),
    };
  } catch (e) { return { ok: false, status: 400, error: (e as Error).message }; }
}
