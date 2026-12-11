import type { DashboardDataset } from '../../api';

/** A widget from a saved dataset (Y2, 2026-12-11), as it is stored. */
export interface DatasetQuery { mode: 'dataset'; dataset: string; label: string; values: string[] }

// The same families the server accepts as numbers (packages/bootstrap/src/dashboard-dataset-query.ts).
const NUMBER_TYPES = new Set(['smallint', 'integer', 'bigint', 'numeric', 'real', 'double precision']);

export function numberColumns(ds: DashboardDataset): string[] {
  return ds.columns.filter((c) => NUMBER_TYPES.has(c.type)).map((c) => c.name);
}

/** A fresh choice for a dataset: its first text column as the label, its first number column as the
 *  number. With no text column the first column is the label. */
export function pickDataset(datasets: DashboardDataset[], name: string): DatasetQuery {
  const ds = datasets.find((d) => d.name === name);
  const nums = ds ? numberColumns(ds) : [];
  const text = ds?.columns.find((c) => !NUMBER_TYPES.has(c.type))?.name;
  const label = text ?? ds?.columns[0]?.name ?? '';
  return { mode: 'dataset', dataset: name, label, values: nums.length ? [nums[0]!] : [] };
}

/** Adds the first number column not yet charted; unchanged when all are. */
export function addNumber(ds: DashboardDataset, q: DatasetQuery): DatasetQuery {
  const next = numberColumns(ds).find((n) => !q.values.includes(n));
  return next ? { ...q, values: [...q.values, next] } : q;
}

/** Removes a number column, but never the last one: a widget charts at least one number. */
export function removeNumber(q: DatasetQuery, name: string): DatasetQuery {
  return q.values.length > 1 ? { ...q, values: q.values.filter((v) => v !== name) } : q;
}

/** The axes of a dataset widget. Its result always names the category `label` and the number `value`
 *  (packages/bootstrap/src/dashboard-dataset-query.ts), so a preview sets both and keeps the rest. */
export function datasetAxes<V extends Record<string, unknown>>(visual: V): V & { xAxisKey: string; yAxisKey: string } {
  return { ...visual, xAxisKey: 'label', yAxisKey: 'value' };
}

/** The settings Save stores. A dataset widget gets the dataset axes even when Save runs before its
 *  preview has returned; any other widget is saved as it is. */
export function visualToSave<V extends Record<string, unknown>>(mode: string, visual: V): V {
  return mode === 'dataset' ? datasetAxes(visual) : visual;
}
