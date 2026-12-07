import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ createAppContext: vi.fn(), get: vi.fn(), getByName: vi.fn() }));

vi.mock('@openldr/config', () => ({ loadConfig: vi.fn(() => ({ config: true })) }));
vi.mock('@openldr/bootstrap', () => ({
  createAppContext: mocks.createAppContext,
  dialectFor: (type: string) => (type === 'postgres' || type === 'microsoft-sql' ? type : null),
}));
vi.mock('@openldr/db', () => ({
  createCustomQueryStore: () => ({ get: mocks.get, getByName: mocks.getByName }),
  referenceCapture: {},
}));

// runQueryPage, the run the Query page uses, runs for real against a fake connector.
import { footer, paramValues, runQueryRun } from './query-run';

const QUERY = {
  id: 'cq_1', name: 'tb by site', connectorId: 'c1', sql: "select site, n from t where site = {{param.site}}",
  params: [{ id: 'site', label: 'Site', type: 'text', required: true }, { id: 'when', label: 'When', type: 'daterange', required: false }],
};

describe('query run', () => {
  let out: string;
  let err: string;
  let connectorType: string;
  let found: number;
  const sqls: { sql: string; rowCap?: number; offset?: number }[] = [];
  const close = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    out = '';
    err = '';
    connectorType = 'postgres';
    found = 2;
    sqls.length = 0;
    mocks.get.mockResolvedValue(null);
    mocks.getByName.mockImplementation(async (name: string) => (name === QUERY.name ? QUERY : null));
    mocks.createAppContext.mockImplementation(async () => ({
      connectors: { get: async (id: string) => (id === 'c1' ? { id, type: connectorType, enabled: true } : null) },
      workflows: {
        services: {
          runConnectorSql: async (input: { sql: string; rowCap?: number; offset?: number }) => {
            sqls.push(input);
            if (input.sql.startsWith('select count(*)')) return { columns: [], rows: [{ _n: 42 }] };
            const rows = Array.from({ length: Math.min(found, input.rowCap ?? found) }, (_, i) => ({ site: `S${i}`, n: i }));
            return { columns: [{ key: 'site', label: 'site' }, { key: 'n', label: 'n' }], rows };
          },
        },
      },
      close,
    }));
    vi.spyOn(process.stdout, 'write').mockImplementation((s) => { out += String(s); return true; });
    vi.spyOn(process.stderr, 'write').mockImplementation((s) => { err += String(s); return true; });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('runs a saved query by name with its parameter filled, paged at 1000, and says how many rows exist', async () => {
    expect(await runQueryRun('tb by site', { param: ['site=Ilala'], json: false, csv: false })).toBe(0);
    expect(sqls[0]).toEqual({ connectorId: 'c1', sql: "select site, n from t where site = 'Ilala'", rowCap: 1000, offset: 0 });
    expect(out).toBe('site | n\nS0 | 0\nS1 | 1\n2 rows of 42. Use --offset 2 for the next page.\n');
    expect(close).toHaveBeenCalled();
  });

  it('prints CSV or JSON', async () => {
    expect(await runQueryRun('tb by site', { param: ['site=Ilala'], json: false, csv: true })).toBe(0);
    expect(out).toBe('site,n\nS0,0\nS1,1\n');
    out = '';
    expect(await runQueryRun('tb by site', { param: ['site=Ilala'], json: true, csv: false })).toBe(0);
    expect(JSON.parse(out)).toMatchObject({ rowCount: 2, total: 42, rows: [{ site: 'S0', n: 0 }, { site: 'S1', n: 1 }] });
    expect(JSON.parse(out)).not.toHaveProperty('ok');
  });

  it('on SQL Server says more rows follow only when the probe row proves it', async () => {
    connectorType = 'microsoft-sql';
    found = 5;
    expect(await runQueryRun('tb by site', { param: ['site=Ilala'], limit: '2', offset: '4', json: false, csv: false })).toBe(0);
    expect(sqls).toHaveLength(1);
    expect(sqls[0]).toMatchObject({ rowCap: 3, offset: 4 });
    expect(out.endsWith('2 rows from row 5. More rows follow. Use --offset 6 for the next page.\n')).toBe(true);
  });

  it('refuses a missing query, an unknown parameter and a bad date range', async () => {
    expect(await runQueryRun('nope', { json: false, csv: false })).toBe(1);
    expect(await runQueryRun('tb by site', { param: ['area=x'], json: false, csv: false })).toBe(1);
    expect(await runQueryRun('tb by site', { param: ['site=a', 'when=2026-01-01'], json: false, csv: false })).toBe(1);
    expect(err).toBe(
      'query run refused: no saved query is named "nope"\n'
      + 'query run refused: the query has no parameter "area" (it has site, when)\n'
      + 'query run refused: when is a date range: give when=<from>..<to>\n',
    );
    expect(sqls).toHaveLength(0);
  });

  it('refuses a bad --limit or --offset, and --json with --csv, before opening the database', async () => {
    expect(await runQueryRun('tb by site', { limit: '0', json: false, csv: false })).toBe(1);
    expect(await runQueryRun('tb by site', { limit: '5000', json: false, csv: false })).toBe(1);
    expect(await runQueryRun('tb by site', { offset: '-1', json: false, csv: false })).toBe(1);
    expect(await runQueryRun('tb by site', { json: true, csv: true })).toBe(1);
    expect(err).toBe(
      'query run refused: --limit must be a whole number from 1 to 1000\n'.repeat(2)
      + `query run refused: --offset must be a whole number from 0 to ${Number.MAX_SAFE_INTEGER}\n`
      + 'query run refused: give --json or --csv, not both\n',
    );
    expect(mocks.createAppContext).not.toHaveBeenCalled();
  });

  it('reports a missing required parameter as the run does', async () => {
    expect(await runQueryRun('tb by site', { json: false, csv: false })).toBe(1);
    expect(err).toBe('query run failed: required parameter: site\n');
  });

  it('still refuses a missing required parameter named like an Object property', async () => {
    mocks.getByName.mockResolvedValueOnce({ ...QUERY, sql: 'select {{param.constructor}} as c', params: [{ id: 'constructor', label: 'C', type: 'text', required: true }] });
    expect(await runQueryRun('tb by site', { json: false, csv: false })).toBe(1);
    expect(err).toBe('query run failed: required parameter: constructor\n');
    expect(sqls).toHaveLength(0);
  });

  it('hides a password the driver echoes in its error', async () => {
    const ctx = await mocks.createAppContext();
    ctx.workflows.services.runConnectorSql = async () => { throw new Error('connect failed: postgres://reader:s3cret@db:5432/lab'); };
    mocks.createAppContext.mockResolvedValueOnce(ctx);
    expect(await runQueryRun('tb by site', { param: ['site=Ilala'], json: false, csv: false })).toBe(1);
    expect(err).toContain('query run failed: connect failed');
    expect(err).not.toContain('s3cret');
  });
});

describe('query run helpers', () => {
  it('reads a date range with either side blank', () => {
    const params = [{ id: 'when', label: 'When', type: 'daterange' as const, required: false }];
    expect(paramValues(params, ['when=2026-01-01..'])).toEqual({ ok: true, values: { when: { from: '2026-01-01', to: '' } } });
    expect(paramValues(params, ['when=..2026-02-01'])).toEqual({ ok: true, values: { when: { from: '', to: '2026-02-01' } } });
    expect(paramValues(params, ['when=a..b', 'when=c..d'])).toEqual({ ok: false, error: 'when is given twice' });
  });

  it('does not claim more rows when the page is the last one', () => {
    const page = { ok: true as const, columns: [], rows: [], rowCount: 3, ms: 1 };
    expect(footer({ ...page, total: 3 }, 0)).toBe('3 rows.');
    expect(footer(page, 0)).toBe('3 rows.');
    expect(footer({ ...page, rowCount: 1, hasMore: false }, 10)).toBe('1 row from row 11.');
  });
});
