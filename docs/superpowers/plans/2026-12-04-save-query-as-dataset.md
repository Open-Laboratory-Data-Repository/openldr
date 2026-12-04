# Save a Custom Query as a Dataset Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A person with Manage saved queries turns a saved custom query with no parameters into a
warehouse dataset `dataset.q_<name>` from the Query page or the CLI, and it rebuilds like a pack
dataset.

**Architecture:** Reuse the pack dataset machinery. `warehouse_datasets` gets a nullable
`source_query_id` beside a now-nullable `owner_pack`. The dataset service gains three query
operations in `@openldr/bootstrap`, which the Fastify routes and the CLI both call. Saving or deleting
a query, and a query import that replaces one, keep its dataset in step.

**Tech Stack:** TypeScript, Kysely (internal DB and PostgreSQL warehouse), Fastify, React with shadcn,
commander CLI, vitest with pg-mem.

**Spec:** `docs/superpowers/specs/2026-12-04-save-query-as-dataset-design.md`

## Global Constraints

- Branch `feat/save-query-as-dataset` in a worktree off local `main` (bc6461b56 or later).
- Migration number **150** (`150_query_datasets.ts`). No branch claims 150 on 2026-12-04; check again
  before merging (CLAUDE.md, Migrations).
- Table name is `dataset.q_<name>`. `<name>` is what the user types. The full name `q_<name>` must
  pass the existing rule `/^(?!.*__)[a-z][a-z0-9_]{2,47}$/` (`packages/db/src/warehouse-dataset-build.ts:11`).
- A pack dataset name starting `q_` is refused from now on, so the two can never clash. No published
  pack uses one (checked 2026-12-04).
- Eligible query: no parameters (`params` empty), connector is the enabled connector named
  `DEFAULT_CONNECTOR_NAME` (`packages/bootstrap/src/seed.ts:53`, the test `apps/server/src/app.ts:241`
  uses), `managed_origin` is null, not recorded as a pack item, and a PostgreSQL warehouse.
- Permission: the existing `MANAGE` (`query.run` + `query.manage`) in `apps/server/src/query-routes.ts:43`.
- Audit actions: `dataset.createFromQuery`, plus the existing `dataset.rebuild` and `dataset.delete`.
  CLI audit through `cliActor()`.
- Studio: actions in the existing dots menus, a Sheet for the name (label left, input right, no
  SheetFooter), shadcn only, toasts for results (`sonner`), en/fr/pt strings.
- No em dashes in new docs or copy.

## Review Focus

- A query edited to add a parameter: the save is refused with a reason, and the query keeps its old
  SQL and its dataset. Test in Task 3 and Task 4.
- A dataset name with capitals, with `__`, or longer than 46 characters (so `q_<name>` passes 48): refused before anything is written. Task 3.
- Deleting a query whose dataset build is running: the table and the row both go, after the build's
  turn. Task 3 (service `removeForQuery` runs in the build queue).
- A query import with replace onto a linked query whose new SQL has a parameter: that query is
  reported as refused and keeps its SQL; the rest of the file imports. Task 5.
- A pack query or a synced query: the menu entry is off with its reason, and the route refuses it.
  Task 4 and Task 6.

---

### Task 1: Store and migration

**Files:**
- Create: `packages/db/src/migrations/internal/150_query_datasets.ts` and register it in `index.ts`
- Modify: `packages/db/src/schema/internal.ts` (warehouse_datasets row type), `packages/db/src/warehouse-dataset-store.ts`
- Test: `packages/db/src/warehouse-dataset-store.test.ts`

**Interfaces:**
- Produces: `WarehouseDataset.ownerPack: string | null`, `WarehouseDataset.sourceQueryId: string | null`.
- Produces: `WarehouseDatasetStore.putForQuery(queryId: string, def: WarehouseDatasetDef): Promise<void>`:
  inserts, or updates the row already linked to `queryId`. A changed SQL clears the build fields as
  `replaceForPack` does. Throws `dataset <name> belongs to <owner>` when the name is taken by a pack or
  by another query (owner text: the pack id, or `query <id>`).
- Produces: `WarehouseDatasetStore.getByQuery(queryId: string): Promise<WarehouseDataset | undefined>`.
- `replaceForPack` treats a row with `owner_pack` null as owned by someone else.

- [ ] **Step 1: Write the failing tests** in `warehouse-dataset-store.test.ts`:
  `putForQuery inserts a query dataset with ownerPack null and sourceQueryId set`;
  `putForQuery with new SQL clears builtAtSeq`; `putForQuery refuses a name a pack owns`;
  `replaceForPack refuses a name a query dataset owns` (message `dataset q_x belongs to query cq_1`);
  `getByQuery finds the linked row`.
- [ ] **Step 2: Run** `pnpm --filter @openldr/db exec vitest run src/warehouse-dataset-store.test.ts`. Expected: FAIL.
- [ ] **Step 3: Migration 150:** add `source_query_id text null`, drop not-null on `owner_pack`, add a
  check that exactly one of the two is set, and a unique index on `source_query_id`.
- [ ] **Step 4: Implement** the store changes above.
- [ ] **Step 5: Run** the store tests and `packages/db/src/migrations/internal/registration.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(db): datasets can belong to a saved query (migration 150)`.

### Task 2: Which queries may become a dataset

**Files:**
- Modify: `packages/db/src/pack-item-store.ts` (`PackItemKind` gains `'custom-query'`)
- Modify: `packages/bootstrap/src/content-pack-install.ts:213` (record each created or replaced query as a pack item)
- Modify: `packages/db/src/custom-query-store.ts` (`CustomQuery.managedOrigin: string | null`)
- Create: `packages/bootstrap/src/query-dataset-eligibility.ts`
- Test: `packages/bootstrap/src/query-dataset-eligibility.test.ts`, and the pack install test that covers `custom-queries`

**Interfaces:**
- Produces: `type QueryDatasetRefusal = 'parameters' | 'connector' | 'pack' | 'central' | 'engine'`.
- Produces: `queryDatasetEligibility(q: CustomQuery, ctx: { warehouseConnectorId: string | null; engine: 'postgres' | 'mssql' | 'mysql'; packQueryIds: Set<string> }): { ok: true } | { ok: false; reason: QueryDatasetRefusal }`.
  Checked in this order: engine, central, pack, connector, parameters.

- [ ] **Step 1: Write the failing tests:** one per refusal reason, one `ok`, and in the pack install
  test `a pack's queries are recorded as custom-query pack items`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the kind, the recording, the field and the function.
- [ ] **Step 4: Run** them. Expected: PASS.
- [ ] **Step 5: Commit** `feat(query): know which saved queries may become a dataset`.

### Task 3: Dataset service operations for queries

**Files:**
- Modify: `packages/bootstrap/src/warehouse-datasets.ts`
- Test: `packages/bootstrap/src/warehouse-datasets.test.ts`

**Interfaces:**
- Consumes: Task 1 store methods.
- Produces on `WarehouseDatasetService`:
  - `saveForQuery(queryId: string, sql: string, name: string): Promise<DatasetBuildResult>`: name is the
    user part; stores `q_<name>`; checks engine, `validateSelectSql(sql, 'postgres')` and the name
    rule; places it in no group; builds it in its turn and returns the build result.
  - `followQuery(queryId: string, sql: string, params: unknown[]): Promise<void>`: no-op when the query
    has no dataset; throws `QueryDatasetRuleError` (exported) when `params` is not empty or the SQL
    fails `validateSelectSql`, before anything is written; otherwise `putForQuery` and a rebuild.
  - `removeForQuery(queryId: string): Promise<void>`: drops the table and the row in the build queue;
    no-op when none.
- `check()` refuses a pack dataset name starting `q_`.

- [ ] **Step 1: Write the failing tests:** `saveForQuery builds dataset.q_orders`;
  `saveForQuery refuses the names Orders, x__y and a 47-character name, and writes nothing`;
  `followQuery with a parameter throws QueryDatasetRuleError and leaves the row`;
  `followQuery with new SQL rebuilds`; `removeForQuery drops table and row`;
  `removeForQuery during a running build waits its turn, then drops both`;
  `check refuses a pack dataset named q_x`.
- [ ] **Step 2: Run** `pnpm --filter @openldr/bootstrap exec vitest run src/warehouse-datasets.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the three methods and the `q_` refusal.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(datasets): save, follow and remove a dataset for a saved query`.

### Task 4: Routes

**Files:**
- Modify: `apps/server/src/query-routes.ts`, `apps/server/src/app.ts` (wire the new service methods and the eligibility context)
- Test: `apps/server/src/query-routes.test.ts`

**Interfaces:**
- Produces: `POST /api/custom-queries/:id/dataset` with body `{ name: string }`, `MANAGE`. 200
  `{ name: 'q_<name>', ok, rows?, ms?, error? }`; 404 unknown query; 409 name taken;
  400 `{ error, reason }` where reason is a `QueryDatasetRefusal` or `'name'`.
- `GET /api/custom-queries` adds per query `dataset: string | null` and `datasetRefusal: QueryDatasetRefusal | null`.
- `PUT /api/custom-queries/:id` calls `followQuery` before `update`; on `QueryDatasetRuleError` it
  answers 400 `{ error, reason: 'dataset' }` and writes nothing.
- `DELETE /api/custom-queries/:id` calls `removeForQuery` first.
- `GET /api/query/warehouse-datasets` rows gain `sourceQueryId` and `sourceQueryName`.

- [ ] **Step 1: Write the failing route tests** for each status above, and that the audit records `dataset.createFromQuery`.
- [ ] **Step 2: Run** `pnpm --filter @openldr/server exec vitest run src/query-routes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the routes. Keep `return` on every `reply.send` path (server lint).
- [ ] **Step 4: Run** the tests and `pnpm --filter @openldr/server lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(query): routes to save a query as a dataset`.

### Task 5: Query import keeps datasets in step

**Files:**
- Modify: `packages/bootstrap/src/custom-query-transfer.ts:158` (replace path)
- Test: `packages/bootstrap/src/custom-query-transfer.test.ts`

**Interfaces:**
- `TransferDeps` gains optional `followQuery?: (queryId: string, sql: string, params: unknown[]) => Promise<void>`.
- `ImportOutcome` gains `'refused'`, with `reason?: string` on that result row.

- [ ] **Step 1: Write the failing test:** `replace onto a linked query with a parameter is refused and keeps its SQL, others import`.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement:** call `followQuery` before `update`; on `QueryDatasetRuleError` push `refused` and continue.
- [ ] **Step 4: Run** the transfer tests and the content pack install tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(query): an import that replaces a query keeps its dataset in step`.

### Task 6: Studio

**Files:**
- Modify: `apps/studio/src/query/tree/ExplorerTree.tsx:359-373` (query menu), `:442-445` (dataset menu)
- Modify: `apps/studio/src/query/api.ts`, `apps/studio/src/query/custom-query-types.ts`, `apps/studio/src/query/DatasetInfoSheet.tsx:33`
- Create: `apps/studio/src/query/SaveAsDatasetSheet.tsx` (copy the shape of the rename sheet in ExplorerTree)
- Modify: `apps/studio/src/i18n/en.ts`, `fr.ts`, `pt.ts`
- Test: `apps/studio/src/query/tree/ExplorerTree.test.tsx`, `SaveAsDatasetSheet.test.tsx`

**Interfaces:**
- Consumes: Task 4 routes and fields.
- Strings (en): `query.dataset.saveAs` "Save as dataset"; `query.dataset.refusal.parameters` "Queries
  with parameters cannot be saved as a dataset"; `.connector` "Only queries on the warehouse can be a
  dataset"; `.pack` "This query came from a content pack"; `.central` "This query came from central";
  `.engine` "Datasets need a PostgreSQL warehouse"; `query.dataset.fromQuery` "From query";
  `query.dataset.deleteWithQuery` "This query has the dataset {name}. Deleting the query deletes the dataset too."

- [ ] **Step 1: Write the failing tests:** the menu shows Save as dataset for an eligible query and a
  disabled entry with its reason otherwise; the sheet sends `{ name }` and toasts the result; Details
  shows "From query"; the delete confirm shows the dataset line.
- [ ] **Step 2: Run** `pnpm --filter @openldr/studio exec vitest run src/query`. Expected: FAIL.
- [ ] **Step 3: Implement** the menu entries, sheet, Details line, delete line and strings.
- [ ] **Step 4: Run** the tests and `apps/studio/src/i18n/parity.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(studio): save a custom query as a dataset`.

### Task 7: CLI, docs, phone check

**Files:**
- Modify: `packages/cli/src/program.ts:1155` (query group), `packages/cli/src/db.ts:214` (list shows the source query)
- Modify: `apps/studio/src/docs/0.1.8/{en,fr,pt}/query.md` (new section after "Use a dataset a pack installed")
- Modify: `apps/web/src/docs/0.1.8/{en,fr,pt}/cli.md` (the `query` row)
- Test: the CLI test beside `program.ts` query commands

**Interfaces:**
- `openldr query dataset <query-name> --name <name> [--json]`: calls `saveForQuery` through the
  shared service, audited as `dataset.createFromQuery` with `cliActor()`; prints `dataset q_<name>: built (<rows> rows, <ms> ms)` or the refusal reason; exit 1 on refusal.

- [ ] **Step 1: Write the failing CLI test** for a built dataset and a refused one.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement** the command and the list column; write the guide section "Save a query
  as a dataset" in the HOW-TO template (`apps/studio/src/docs/HOW-TO-TEMPLATE.md`) in en, fr, pt.
- [ ] **Step 4: Run** the CLI tests and `pnpm --filter @openldr/studio exec vitest run src/docs`. Expected: PASS.
- [ ] **Step 5: Browser check** on a branch install: menu, sheet, list, Details, delete prompt, and the
  page at 375 x 812. Screenshots on the screenshot Artifact page.
- [ ] **Step 6: Commit** `feat(cli): openldr query dataset, and the guide`.

### Task 8: Gate, merge, changelog

- [ ] **Step 1:** `pnpm turbo run test --force --concurrency=2 --continue` and `pnpm turbo run typecheck --force --concurrency=2`. Expected: every task successful.
- [ ] **Step 2:** One real PostgreSQL check on the branch install: save a query as a dataset, load a
  record, see the refresher rebuild it.
- [ ] **Step 3:** Merge to local `main` only after the operator says so; then `pnpm make:changelog` and commit `apps/web/src/landing/changelog.json`.
