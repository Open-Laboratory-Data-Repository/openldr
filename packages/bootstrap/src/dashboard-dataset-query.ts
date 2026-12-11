import { assertDatasetName } from '@openldr/db';
import type { ReportColumn, ReportResultData } from '@openldr/reporting';
import { DashboardQueryError } from './dashboard-query-error';

/**
 * A dashboard widget that charts a saved dataset as it is (Y2, 2026-12-11). No SQL comes from the
 * browser: the dataset and column names are checked against the dataset's real columns, and the
 * SELECT is written here from quoted names. So it runs with Dashboard raw SQL off.
 */

/** One column of `dataset.<name>`, its type as `information_schema.columns.data_type` gives it. */
export interface DatasetColumn { name: string; type: string }

export interface DatasetQueryDeps {
  /** The dataset's columns in order, or null when there is no such dataset. */
  columns(name: string): Promise<DatasetColumn[] | null>;
  /** Runs the written SELECT with the widget timeout and row cap. */
  run(sql: string): Promise<{ rows: Record<string, unknown>[] }>;
}

// The studio repeats this list in apps/studio/src/dashboard/editor/datasetForm.model.ts; change both.
const NUMBER_TYPES = new Set(['smallint', 'integer', 'bigint', 'numeric', 'real', 'double precision']);

export function isNumberType(type: string): boolean {
  return NUMBER_TYPES.has(type);
}

/** The datasets the widget editor offers: built, not being deleted, still in the warehouse, and with at
 *  least one number column, since a widget charts at least one number. */
export async function chartableDatasets(
  entries: { name: string; builtAt: unknown; deleting: boolean }[],
  columns: (name: string) => Promise<DatasetColumn[] | null>,
): Promise<{ name: string; columns: DatasetColumn[] }[]> {
  const out: { name: string; columns: DatasetColumn[] }[] = [];
  for (const d of entries) {
    if (d.deleting || d.builtAt === null) continue;
    const cols = await columns(d.name);
    if (cols && cols.some((c) => isNumberType(c.type))) out.push({ name: d.name, columns: cols });
  }
  return out;
}

const quote = (id: string): string => `"${id.replace(/"/g, '""')}"`;

export async function runDatasetWidget(
  deps: DatasetQueryDeps,
  q: { dataset: string; label: string; values: string[] },
  rowCap: number,
): Promise<ReportResultData> {
  try { assertDatasetName(q.dataset); } catch (e) { throw new DashboardQueryError((e as Error).message); }
  const cols = await deps.columns(q.dataset);
  if (!cols) throw new DashboardQueryError(`the dataset \`${q.dataset}\` no longer exists`);
  const byName = new Map(cols.map((c) => [c.name, c]));
  for (const name of [q.label, ...q.values]) {
    if (!byName.has(name)) throw new DashboardQueryError(`the dataset has no column \`${name}\``);
  }
  for (const name of q.values) {
    if (!isNumberType(byName.get(name)!.type)) throw new DashboardQueryError(`\`${name}\` is not a number column`);
  }
  const one = q.values.length === 1;
  const picks = one
    ? [`${quote(q.label)} as "label"`, `${quote(q.values[0]!)} as "value"`]
    : [`${quote(q.label)} as "label"`, ...q.values.map((v, i) => `${quote(v)} as "v${i}"`)];
  const sql = `select ${picks.join(', ')} from "dataset".${quote(q.dataset)} limit ${Math.max(1, Math.floor(rowCap))}`;
  const { rows } = await deps.run(sql);
  const label: ReportColumn = { key: 'label', label: q.label, kind: 'string' };
  const value: ReportColumn = { key: 'value', label: one ? q.values[0]! : 'value', kind: 'number' };
  if (one) return { columns: [label, value], rows, chart: { type: 'bar', x: 'label', y: 'value' } };
  // Several numbers: one row per label and column, the shape the chart widgets pivot into series.
  const long = rows.flatMap((r) => q.values.map((v, i) => ({ label: r.label, series: v, value: r[`v${i}`] })));
  return {
    columns: [label, { key: 'series', label: 'series', kind: 'string' }, value],
    rows: long,
    chart: { type: 'bar', x: 'label', y: 'value' },
  };
}
