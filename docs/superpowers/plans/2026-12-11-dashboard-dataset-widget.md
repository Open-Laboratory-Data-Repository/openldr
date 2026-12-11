# Dashboard widget from a dataset Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A third widget source, Dataset, that charts a saved dataset's rows as they are, with no SQL typed and raw SQL off.

**Architecture:** A new `mode: 'dataset'` in the stored widget query. The server checks the dataset and its columns against `information_schema`, writes the SELECT itself from quoted identifiers, and returns rows shaped as `label`/`value` (or `label`/`series`/`value` for several number columns) so the existing chart widgets draw them unchanged. The studio editor gets a Dataset form fed by a new list endpoint.

**Tech Stack:** TypeScript, zod, Kysely, Fastify, React with shadcn/ui, vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-dashboard-dataset-widget-design.md`

## Global Constraints

- No SQL text from the browser in dataset mode. Only checked identifiers reach the SQL.
- Works with `dashboard.raw_sql` off.
- Picking a dataset needs `dashboards.edit` and `query.run`.
- A person with a data limit gets no datasets; a dataset widget refuses them with `NO_SCOPE_LINK`.
- Datasets only on a PostgreSQL warehouse. Otherwise: "datasets need a PostgreSQL warehouse".
- Errors, verbatim: "the dataset `<name>` no longer exists", "the dataset has no column `<col>`", "`<col>` is not a number column".
- Same timeout and row cap as Builder widgets: settings `dashboard.sql_timeout_ms`, `dashboard.sql_row_cap`.
- AGENTS.md section 5 UI rules (shadcn only, label-left grid). Docs in en, fr and pt.

## Review Focus

1. A dataset deleted after the widget was saved: the widget shows "no longer exists", not a 500. Test in Task 2.
2. A column renamed or dropped by a rebuild: "has no column" error. Test in Task 2.
3. A dataset name or column name with a quote or space in it: refused before any SQL. Test in Task 2.
4. A number column that comes back as text (Postgres bigint): charts still draw. Covered by the existing `numericRows`; Task 2 returns the value under `value` so `ChartWidget` converts it.
5. A limited user opening a dashboard with a dataset widget: a clear refusal, not other facilities' data. Test in Task 3.

## Rulings made while planning

- The spec says the picker shows a dataset's pack label if it has one. `WarehouseDataset` (`packages/db/src/warehouse-dataset-store.ts:7`) has no label field, so the picker shows the name.
- Web docs (`apps/web/src/docs`) cover install, setup and troubleshooting (AGENTS.md section 6). This is a how-to, so only the in-app docs change.
- Row shape: one number column returns `{ label, value }` rows; several return one `{ label, series, value }` row per label and column. `ChartWidget` reads `label`/`value` by default and pivots `series` already (`apps/studio/src/dashboard/widgets/ChartWidget.tsx`, `chartData.ts` `pivotSeries`).

---

### Task 1: The stored query mode

**Files:**
- Modify: `packages/dashboards/src/types.ts` (`WidgetQuerySchema`, near line 135)
- Modify: `apps/studio/src/api.ts:370` (`WidgetQuery`)
- Test: `packages/dashboards/src/types.test.ts`

**Interfaces:**
- Produces: `WidgetQuery` member `{ mode: 'dataset'; dataset: string; label: string; values: string[] }` with `values` at least one entry, in both packages.

- [ ] **Step 1: Write the failing tests** in `types.test.ts`:
  - `it('parses a dataset widget query')`: `WidgetQuerySchema.parse({ mode: 'dataset', dataset: 'q_by_priority', label: 'priority', values: ['count'] })` equals its input.
  - `it('refuses a dataset widget with no number column')`: same with `values: []` throws.
- [ ] **Step 2: Run** `cd packages/dashboards && npx vitest run src/types.test.ts`. Expected: 2 FAIL.
- [ ] **Step 3: Add** the zod member `z.object({ mode: z.literal('dataset'), dataset: z.string().min(1), label: z.string().min(1), values: z.array(z.string().min(1)).min(1) })`, and the same shape to the studio `WidgetQuery` union.
- [ ] **Step 4: Run** the test file and `npx tsc --noEmit -p .` in `packages/dashboards`, `packages/bootstrap`, `apps/server` and `apps/studio`. Expected: PASS, and any typecheck error is a `switch`/`else` that assumed two modes. Fix each by narrowing to `'sql'` explicitly, without new behaviour.
- [ ] **Step 5: Commit** `feat(dashboards): a dataset widget query mode`.

### Task 2: Running a dataset widget

**Files:**
- Create: `packages/bootstrap/src/dashboard-dataset-query.ts`
- Test: `packages/bootstrap/src/dashboard-dataset-query.test.ts`
- Modify: `packages/bootstrap/src/index.ts:1135-1170` (`runDashboardQuery`)

**Interfaces:**
- Produces:
  ```ts
  export interface DatasetColumn { name: string; type: string }   // information_schema data_type
  export interface DatasetQueryDeps {
    columns(name: string): Promise<DatasetColumn[] | null>;       // null = no such dataset
    run(sql: string): Promise<{ columns: { key: string }[]; rows: Record<string, unknown>[] }>;
  }
  export function isNumberType(type: string): boolean;             // smallint integer bigint numeric real double precision
  export async function runDatasetWidget(deps: DatasetQueryDeps, q: { dataset: string; label: string; values: string[] }, rowCap: number): Promise<{ columns: { key: string }[]; rows: Record<string, unknown>[] }>;
  ```
  Throws `DashboardQueryError` (from `index.ts`, move it if the import would be circular) with the spec's messages.

- [ ] **Step 1: Write the failing tests** with fake `deps`:
  - `refuses a name the dataset rule refuses before reading anything`: dataset `'a"; drop'` rejects with the `assertName` message; `columns` never called.
  - `says the dataset no longer exists`: `columns` → `null`; message ``the dataset `q_x` no longer exists``.
  - `says a missing column`: label `'nope'`; message ``the dataset has no column `nope` ``.
  - `refuses a text column as a number`: values `['priority']` where its type is `text`; message `` `priority` is not a number column ``.
  - `writes the select from quoted names and the row cap`: `run` receives exactly `select "priority" as "label", "count" as "value" from "dataset"."q_by_priority" limit 500` for cap 500.
  - `shapes several number columns as series rows`: values `['a','b']`, run returns `[{ label: 'x', v0: 1, v1: 2 }]`; result rows `[{ label: 'x', series: 'a', value: 1 }, { label: 'x', series: 'b', value: 2 }]`, columns `label`, `series`, `value`.
- [ ] **Step 2: Run** `cd packages/bootstrap && npx vitest run src/dashboard-dataset-query.test.ts`. Expected: FAIL, module missing.
- [ ] **Step 3: Implement** `runDatasetWidget`. Check order: `assertName(dataset)` (from `@openldr/db`), `columns`, each column exists, each value is a number type. Several values select `"<v>" as "v<i>"` then reshape in JS. Quote identifiers by doubling `"`.
- [ ] **Step 4: Wire it** in `runDashboardQuery`, before the SQL branch: on `q.mode === 'dataset'`, refuse when `cfg.TARGET_STORE_ADAPTER !== 'pg'` with "datasets need a PostgreSQL warehouse"; else call `runDatasetWidget` with `columns` reading `information_schema.columns where table_schema = 'dataset' and table_name = $1 order by ordinal_position` through `reportingDb`, and `run` through `runSqlQuery(reportingDb, sql, { timeoutMs, rowCap, withDeadline }, 'postgres')`. The existing first line already refuses a limited scope for every mode but builder; keep it.
- [ ] **Step 5: Run** the test file and the bootstrap typecheck. Expected: PASS.
- [ ] **Step 6: Commit** `feat(dashboards): run a dataset widget from checked names`.

### Task 3: The list endpoint and the routes

**Files:**
- Modify: `packages/bootstrap/src/index.ts` (`DashboardsApi`, line 189; `dashboards` object, line 1177)
- Modify: `apps/server/src/dashboards-routes.ts`
- Test: `apps/server/src/dashboards-routes.test.ts` (or the file that holds the dashboards route tests)

**Interfaces:**
- Consumes: Task 2's column reader.
- Produces: `DashboardsApi.datasets(scope?: DataScope): Promise<{ name: string; columns: DatasetColumn[] }[]>`, and `GET /api/dashboards/datasets`.

- [ ] **Step 1: Write the failing route tests:**
  - `GET /api/dashboards/datasets answers 403 without query.run`, for a user with `dashboards.edit` only.
  - `GET /api/dashboards/datasets lists names and columns` with both capabilities: body equals the fake `datasets()` result.
  - `a limited user gets an empty list`: `datasets` is called with the limited scope and the route returns `[]`.
  - `POST /api/dashboards/query runs a dataset widget with raw SQL off`: answers 200.
  - `saving a dashboard with a dataset widget is allowed with raw SQL off` (the authoring gate near line 54 only reads `mode: 'sql'`).
  - `a limited user's dataset widget answers the NO_SCOPE_LINK error`.
- [ ] **Step 2: Run** `cd apps/server && npx vitest run src/dashboards-routes.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** `datasets()`: `[]` when scope is limited or the warehouse is not `pg`; else `warehouseDatasets.list()` without `deleting` and without a null `builtAt`, each with its columns. Route: `{ preHandler: [requireCapability('dashboards.edit'), requireCapability('query.run')] }`.
- [ ] **Step 4: Run** the route tests and the server lint (`pnpm --filter @openldr/server lint`). Expected: PASS.
- [ ] **Step 5: Commit** `feat(dashboards): list datasets for the widget editor`.

### Task 4: The editor

**Files:**
- Create: `apps/studio/src/dashboard/editor/DatasetForm.tsx`
- Test: `apps/studio/src/dashboard/editor/DatasetForm.test.tsx`
- Modify: `apps/studio/src/api.ts` (add `fetchDashboardDatasets(): Promise<DashboardDataset[]>`)
- Modify: `apps/studio/src/dashboard/editor/WidgetEditorDialog.tsx` (mode state at line 202, mode switch, preview, save)
- Modify: `apps/studio/src/i18n` locale files for en, fr and pt (new keys under `dashboard.editor.dataset.*`)

**Interfaces:**
- Consumes: Task 1's type, Task 3's endpoint.
- Produces: `DatasetForm({ datasets, value, onChange })` where `value` and `onChange` use the Task 1 shape.

- [ ] **Step 1: Write the failing tests:**
  - `DatasetForm`: `shows the dataset, label and number pickers`; `picking a dataset sets the label to its first text column and the numbers to its first number column`; `offers only number columns as numbers`; `adds and removes a number column`.
  - `WidgetEditorDialog`: `offers Dataset only when the list has datasets` (mock `fetchDashboardDatasets` to `[]`, then to one dataset); `previews a dataset widget through runWidgetQuery with mode dataset`.
- [ ] **Step 2: Run** `cd apps/studio && npx vitest run src/dashboard/editor`. Expected: new tests FAIL.
- [ ] **Step 3: Implement.** `DatasetForm` uses `grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-3`, shadcn `Select`, and copies `BuilderForm.tsx` for layout. The dialog fetches the list only when `hasCapability('query.run')`, shows Dataset in the mode switch only when it is not empty, and saves `{ mode: 'dataset', ... }` with the chart's `visual.xAxisKey`/`yAxisKey` left unset (defaults `label`/`value`). Every new string gets en, fr and pt keys.
- [ ] **Step 4: Run** the studio editor tests and `npx tsc --noEmit -p .` in `apps/studio`. Expected: PASS.
- [ ] **Step 5: Phone check:** build or run the studio, open the widget editor at 375x812 with `resize_window`, take a screenshot, confirm no sideways scroll. Say that the bottom edge is not proven without a real phone.
- [ ] **Step 6: Commit** `feat(studio): a Dataset source in the widget editor`.

### Task 5: Docs

**Files:**
- Modify: `apps/studio/src/docs/0.1.8/en/dashboard.md`, `fr/dashboard.md`, `pt/dashboard.md`

- [ ] **Step 1:** Add a section "Chart a dataset" following `apps/studio/src/docs/HOW-TO-TEMPLATE.md`: where the Dataset choice is, what to pick, that it shows the dataset as it is, that dashboard filters do not change it, and that people with a data limit cannot use it. Translate into fr and pt.
- [ ] **Step 2: Run** `cd apps/studio && npx vitest run src/docs`. Expected: PASS (validation, toc, search).
- [ ] **Step 3: Commit** `docs(dashboards): chart a dataset, en fr pt`.

### Finish

- [ ] Full gate: `pnpm turbo run test --force --concurrency=2 --continue` and `pnpm turbo run typecheck --force --concurrency=2`, read both exit codes.
- [ ] Codex reviews the branch over the relay. Move on only when both agree.
- [ ] Ask the operator before merging into local `main`. After the merge, `pnpm make:changelog` and commit `apps/web/src/landing/changelog.json`.
- [ ] HONEST NON-PROOF to state: pg-mem has no `information_schema` dataset tables, so the column reader runs only on a live install. The dev stack runs `main`, so a live check of this branch needs its own install; say so before starting one.
