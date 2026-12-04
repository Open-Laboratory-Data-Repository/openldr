# Save a custom query as a dataset

Date: 2026-12-04. Status: draft for the operator's approval.

## Why

The operator's team writes custom queries on the Query page. For speed they normally turn a heavy
query into a dataset: run it once, keep the result as a table, and point reports at the table. In a
demo nobody could find how to do that in OpenLDR, because only a content pack can make that kind of
dataset today (goal audit G1 and G2, `docs/testing/goal-audit-2026-12-04.md`).

The machinery already exists for packs (`2026-11-19-pack-summary-tables-design.md`). A pack dataset
is a name and one SELECT. CE keeps its result as the warehouse table `dataset.<name>`, rebuilds it
after the warehouse changes, and lists it under Datasets on the Query page with Details, Rebuild and
Delete. On 2.3 million requests it took two reports from 37 and 31 seconds to 4.5 and 2.9
(`packages/bootstrap/src/warehouse-datasets.ts:9`).

## Goal

A user with **Manage saved queries** turns a saved custom query into a dataset from the Query page,
in a few clicks, and gets the same fast table a pack dataset gives.

Not in scope here:

- Showing a dataset in a dashboard widget's **Data** picker. That is the second piece, designed
  after this one ships.
- Workflow datasets (Materialize Dataset). Their opt-in publish and JSON column were decided in
  `2026-06-23-workflow-builder-sp3c-dataset-queryability-design.md` and stay as they are.
- Queries with parameters (below).

Anti-goal: a second, different kind of dataset. A saved-query dataset must look and behave like a
pack dataset everywhere it shows, except for who owns it.

## Approaches considered

- **A. Reuse the pack dataset machinery (chosen by the operator).** A real warehouse table, rebuilt
  on change, with the existing list, details, rebuild and delete.
- **B. Create a workflow with Materialize Dataset behind the scenes.** Rejected: its rows are JSON in
  the internal database, so it is not faster, which is the whole point.

## Decisions

Operator's decisions:

1. Approach A.
2. Only a query with **no parameters** can be saved as a dataset in this version. The menu entry is
   off for a query with parameters, with a line saying why. A team removes the date filter, stores
   the whole result, and filters the fast table afterwards.

Claude's calls, open to change:

3. **Only a query on this install's warehouse.** A dataset is built inside the warehouse database,
   so its SELECT must read the warehouse. The entry is off for a query on another connector, with a
   line saying why. Pack datasets also need a PostgreSQL warehouse; the same rule and message apply.
4. **The dataset follows its query.** It keeps a link to the query, not a copy of the SQL. Saving a
   change to the query's SQL updates the dataset and rebuilds it. If the changed SQL no longer
   passes the dataset rules (one read-only SELECT, no parameters), the save is refused with the
   reason, and the query keeps its old SQL.
5. **Deleting the query asks about the dataset.** The confirm prompt says the query has a dataset
   and that deleting the query deletes the dataset too. Deleting only the dataset keeps the query.
6. **Name.** The user picks the dataset name when saving. The default is the query name in the
   form the existing rules allow (lower case, underscores). A name a pack already uses is refused.
7. **Owner shown as the query.** Details shows "From query: <name>" where a pack dataset shows its
   pack. It sits in the Datasets list with the others, in the user's chosen group.
8. **Same rebuild rules as packs.** Rebuilt after the warehouse changes, by the existing refresher,
   with the same read-only, one-statement and time-limit guards.
9. **Only a query a person made can become a dataset.** A query that came from a content pack or
   from a national server by sync is not offered **Save as dataset**, because a pack update or a
   sync can change or delete it with nobody to ask. Those queries can still read a dataset.
10. **A query import that replaces a linked query** follows decision 4: the dataset rebuilds, and if
   the new SQL breaks the dataset rules, that one query is refused in the import's report and keeps
   its old SQL.
11. **User datasets start with `q_`.** The table is `dataset.q_<name>`, so a user's dataset and a
   pack's can never take the same name. A pack never has to fail, and never takes over a user's
   table. Packs keep their names as they are. The existing name rule still applies (3 to 48
   characters, no double underscore, `packages/db/src/warehouse-dataset-build.ts:12`).

## How it fits the code

- `warehouse_datasets` (migration 131) holds pack datasets with `owner_pack text not null`. A new
  migration adds `source_query_id text null` and lets `owner_pack` be null; exactly one of the two is
  set. Check open branches for the next migration number first (CLAUDE.md, Migrations).
- `WarehouseDatasetService` (`packages/bootstrap/src/warehouse-datasets.ts`) gains save-from-query,
  update-from-query and remove-with-query. Building, refreshing and dropping stay shared.
- Query routes (`apps/server/src/query-routes.ts`) gain one route to save a query as a dataset; the
  existing list, rebuild and delete routes cover the rest. Saving and deleting a query touch the
  dataset as in decisions 4 and 5.
- Studio: the saved query's dots menu gets **Save as dataset**, which opens a sheet with the name
  (label left, input right). The Datasets list and Details sheet show the query owner.
- CLI (AGENTS.md section 6): `openldr query dataset <query> --name <name>` saves it; the existing
  `openldr db datasets` lists, rebuilds and deletes. Audited through `cliActor()`.
- Docs: the Query guide gets "Save a query as a dataset" in en, fr and pt. The G1 pointer to
  Materialize Dataset stays, for workflow datasets.
- Phone: the sheet and menu follow the existing Query page layout at 375 px.
- Changelog: `pnpm make:changelog` after merge.

## Checks

- Route tests pin the save route's shape and refusals (parameters, other connector, name taken,
  non-PostgreSQL warehouse).
- Service tests on pg-mem for save, update-follows-query and delete-with-query; one real PostgreSQL
  check that the table is built and rebuilt.
- A browser check of the menu, the sheet, the list and Details, and the 375 px view.

## Answered by the code (builder check)

- "This install's warehouse" is the enabled connector named `DEFAULT_CONNECTOR_NAME`, the test the
  dataset list already uses (`apps/server/src/app.ts:241`, `packages/bootstrap/src/seed.ts:53`).
- `MANAGE` in the query routes already means Manage saved queries (`query-routes.ts:43`).
- The existing rebuild and delete routes take any `warehouse_datasets` row
  (`query-routes.ts:359-380`), so they cover query datasets unchanged.
- `openldr query` and `openldr db datasets` already exist (`packages/cli/src/program.ts:1155`,
  `packages/cli/src/db.ts:214`).

## Left to the builder

The exact menu wording, how the sheet reports a long first build, and the migration's number.
