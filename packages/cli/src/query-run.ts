// `openldr query run`: runs a saved query the way the Query page's Run does (@openldr/dashboards
// runQueryPage), so the 1000-row cap, the paging and the SELECT-only check are the same.
import { loadConfig } from '@openldr/config';
import { createAppContext, dialectFor } from '@openldr/bootstrap';
import { runQueryPage, type CustomQueryParam, type QueryPageResult } from '@openldr/dashboards';
import { createCustomQueryStore, referenceCapture } from '@openldr/db';
import { toCsv } from '@openldr/reporting';
import { redactError } from './redact-error';

const ROW_CAP = 1000;

export interface QueryRunOpts {
  param?: string[];
  limit?: string;
  offset?: string;
  json: boolean;
  csv: boolean;
}

type Values = Record<string, unknown>;

/** `--param <id>=<value>` into the values the Query page sends. A date range is
 *  `<id>=<from>..<to>`, and either side may be left blank. Every id must be one the query
 *  declares, and each may be given once. */
export function paramValues(params: CustomQueryParam[], pairs: string[]): { ok: true; values: Values } | { ok: false; error: string } {
  // No prototype, so a parameter named like an Object property (constructor, toString) is not
  // read as given when it was left out.
  const values: Values = Object.create(null) as Values;
  for (const pair of pairs) {
    const at = pair.indexOf('=');
    if (at <= 0) return { ok: false, error: `--param needs <id>=<value>, not "${pair}"` };
    const id = pair.slice(0, at).trim();
    const raw = pair.slice(at + 1);
    const p = params.find((x) => x.id === id);
    if (!p) {
      const known = params.map((x) => x.id).join(', ');
      return { ok: false, error: `the query has no parameter "${id}"${known ? ` (it has ${known})` : ' (it has none)'}` };
    }
    if (Object.hasOwn(values, id)) return { ok: false, error: `${id} is given twice` };
    if (p.type === 'daterange') {
      const dots = raw.indexOf('..');
      if (dots < 0) return { ok: false, error: `${id} is a date range: give ${id}=<from>..<to>` };
      values[id] = { from: raw.slice(0, dots).trim(), to: raw.slice(dots + 2).trim() };
    } else {
      values[id] = raw;
    }
  }
  return { ok: true, values };
}

/** A whole number within bounds, or a refusal naming the option. */
function wholeNumber(name: string, raw: string | undefined, min: number, max: number, fallback: number): { ok: true; n: number } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, n: fallback };
  const n = Number(raw);
  if (!/^\d+$/.test(raw.trim()) || n < min || n > max) return { ok: false, error: `${name} must be a whole number from ${min} to ${max}` };
  return { ok: true, n };
}

/** The line under a human-readable result. It says more rows exist only when the count or the
 *  SQL Server probe row proves it. */
export function footer(out: Extract<QueryPageResult, { ok: true }>, offset: number): string {
  const shown = out.rowCount === 1 ? '1 row' : `${out.rowCount} rows`;
  const from = offset > 0 ? ` from row ${offset + 1}` : '';
  if (out.total !== undefined && out.total > offset + out.rowCount) {
    return `${shown}${from} of ${out.total}. Use --offset ${offset + out.rowCount} for the next page.`;
  }
  if (out.hasMore) return `${shown}${from}. More rows follow. Use --offset ${offset + out.rowCount} for the next page.`;
  return `${shown}${from}.`;
}

export async function runQueryRun(nameOrId: string, opts: QueryRunOpts): Promise<number> {
  const refuse = (msg: string): number => { process.stderr.write(`query run refused: ${msg}\n`); return 1; };
  if (opts.json && opts.csv) return refuse('give --json or --csv, not both');
  const limit = wholeNumber('--limit', opts.limit, 1, ROW_CAP, ROW_CAP);
  if (!limit.ok) return refuse(limit.error);
  const offset = wholeNumber('--offset', opts.offset, 0, Number.MAX_SAFE_INTEGER, 0);
  if (!offset.ok) return refuse(offset.error);

  const ctx = await createAppContext(loadConfig());
  try {
    const store = createCustomQueryStore(ctx.internalDb, referenceCapture);
    const query = (await store.get(nameOrId)) ?? (await store.getByName(nameOrId));
    if (!query) return refuse(`no saved query is named "${nameOrId}"`);
    const values = paramValues(query.params as CustomQueryParam[], opts.param ?? []);
    if (!values.ok) return refuse(values.error);

    // Always paged, so the result says whether more rows exist rather than guessing.
    const out = await runQueryPage({
      connector: async (id) => { const c = await ctx.connectors.get(id); return c ? { type: c.type ?? null, enabled: c.enabled } : null; },
      dialectFor: (type) => dialectFor(type) ?? null,
      runConnectorSql: (input) => {
        const run = ctx.workflows.services.runConnectorSql;
        if (!run) throw new Error('connector SQL runner unavailable');
        return run(input);
      },
    }, { connectorId: query.connectorId, sql: query.sql, params: query.params as CustomQueryParam[], values: values.values, limit: limit.n, offset: offset.n });
    if (!out.ok) {
      process.stderr.write(`query run failed: ${redactError(out.error)}\n`);
      return 1;
    }
    const { ok: _ok, ...result } = out;
    if (opts.csv) process.stdout.write(toCsv(out.columns, out.rows));
    else if (opts.json) process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    else {
      const header = out.columns.map((c) => c.label).join(' | ');
      const body = out.rows.map((r) => out.columns.map((c) => String(r[c.key] ?? '')).join(' | ')).join('\n');
      process.stdout.write(`${header}\n${body || '(no rows)'}\n${footer(out, offset.n)}\n`);
    }
    return 0;
  } catch (err) {
    process.stderr.write(`query run failed: ${redactError(err)}\n`);
    return 1;
  } finally {
    await ctx.close();
  }
}
