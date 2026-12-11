import { describe, expect, it, vi } from 'vitest';
import { runDatasetWidget, isNumberType, chartableDatasets, type DatasetColumn, type DatasetQueryDeps } from './dashboard-dataset-query';

const COLS: DatasetColumn[] = [
  { name: 'priority', type: 'text' },
  { name: 'count', type: 'bigint' },
  { name: 'a', type: 'integer' },
  { name: 'b', type: 'numeric' },
];

function deps(over: Partial<DatasetQueryDeps> & { rows?: Record<string, unknown>[] } = {}) {
  const sqls: string[] = [];
  const d: DatasetQueryDeps = {
    columns: over.columns ?? vi.fn(async () => COLS),
    run: over.run ?? (async (sql) => { sqls.push(sql); return { rows: over.rows ?? [] }; }),
  };
  return { d, sqls };
}

// Y2 (2026-12-11): a dataset widget is checked and its SELECT is written on the server. No SQL from
// the browser reaches the database, only names checked against the dataset's real columns.
describe('runDatasetWidget', () => {
  it('refuses a name the dataset rule refuses before reading anything', async () => {
    const columns = vi.fn(async () => COLS);
    const { d } = deps({ columns });
    await expect(runDatasetWidget(d, { dataset: 'a"; drop', label: 'priority', values: ['count'] }, 500)).rejects.toThrow('dataset name must be');
    expect(columns).not.toHaveBeenCalled();
  });

  it('says the dataset no longer exists', async () => {
    const { d } = deps({ columns: async () => null });
    await expect(runDatasetWidget(d, { dataset: 'q_x', label: 'priority', values: ['count'] }, 500)).rejects.toThrow('the dataset `q_x` no longer exists');
  });

  it('says a missing column', async () => {
    const { d } = deps();
    await expect(runDatasetWidget(d, { dataset: 'q_by_priority', label: 'nope', values: ['count'] }, 500)).rejects.toThrow('the dataset has no column `nope`');
  });

  it('refuses a text column as a number', async () => {
    const { d } = deps();
    await expect(runDatasetWidget(d, { dataset: 'q_by_priority', label: 'count', values: ['priority'] }, 500)).rejects.toThrow('`priority` is not a number column');
  });

  it('writes the select from quoted names and the row cap', async () => {
    const { d, sqls } = deps({ rows: [{ label: 'high', value: '3' }] });
    const r = await runDatasetWidget(d, { dataset: 'q_by_priority', label: 'priority', values: ['count'] }, 500);
    expect(sqls).toEqual(['select "priority" as "label", "count" as "value" from "dataset"."q_by_priority" limit 500']);
    expect(r.rows).toEqual([{ label: 'high', value: '3' }]);
    expect(r.columns.map((c) => c.key)).toEqual(['label', 'value']);
  });

  it('shapes several number columns as series rows', async () => {
    const { d, sqls } = deps({ rows: [{ label: 'x', v0: 1, v1: 2 }] });
    const r = await runDatasetWidget(d, { dataset: 'q_by_priority', label: 'priority', values: ['a', 'b'] }, 500);
    expect(sqls).toEqual(['select "priority" as "label", "a" as "v0", "b" as "v1" from "dataset"."q_by_priority" limit 500']);
    expect(r.rows).toEqual([{ label: 'x', series: 'a', value: 1 }, { label: 'x', series: 'b', value: 2 }]);
    expect(r.columns.map((c) => c.key)).toEqual(['label', 'series', 'value']);
  });

  it('counts the integer and numeric families as numbers, and text as not', () => {
    for (const t of ['smallint', 'integer', 'bigint', 'numeric', 'real', 'double precision']) expect(isNumberType(t)).toBe(true);
    for (const t of ['text', 'character varying', 'date', 'boolean']) expect(isNumberType(t)).toBe(false);
  });

  // A dataset with no number column cannot be saved as a widget (values needs one), so it is not offered.
  it('lists only built datasets that have a number column', async () => {
    const cols: Record<string, DatasetColumn[] | null> = {
      q_ok: COLS,
      q_text: [{ name: 'priority', type: 'text' }],
      q_gone: null,
    };
    const out = await chartableDatasets(
      [{ name: 'q_ok', builtAt: 'x', deleting: false }, { name: 'q_text', builtAt: 'x', deleting: false },
       { name: 'q_gone', builtAt: 'x', deleting: false }, { name: 'q_new', builtAt: null, deleting: false },
       { name: 'q_del', builtAt: 'x', deleting: true }],
      async (n) => cols[n] ?? null,
    );
    expect(out).toEqual([{ name: 'q_ok', columns: COLS }]);
  });
});
