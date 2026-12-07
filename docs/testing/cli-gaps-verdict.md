# OpenLDR CLI gaps: verdict table

Written 2026-12-07 for the webinar question: what can an AI do in OpenLDR through the CLI, and
what still needs Studio? This file is evidence for the operator. It is not a work order. Nothing
here gets built until the operator picks rows.

Source of truth for "what the CLI can do": `openldr commands --json`, run from the main checkout
at `68b8db9cd` with `OPENLDR_SKIP_ENV_FILE=true`. It listed 271 commands. Branch
`feat/openldr-mcp` adds no CLI commands, so the list is the same there.

Method. For each gap I named the one fact that would make it not real and checked that first.
Proof is a `file.ts:line` or a command and its output. I read code. I ran no command against the
dev stack and changed no data. Where a verdict rests on code alone and not on a run, the row says
so.

## Count split

26 gaps: 17 confirmed, 4 refuted, 0 convention-conflict, 5 deferred.

## Verdict table

Rows G01 to G22 come from the checklist (`docs/testing/computer-use-checklist.md`). Rows K1 to K4
are the gaps named in the brief. "Route" means the Studio API route behind the feature. It shows
the feature exists and only the CLI command is missing.

| ID | Finding (plain words, 15 words or fewer) | Verdict | Proof | Cost |
|----|------------------------------------------|---------|-------|------|
| G01 | No command to create, edit, copy, export, import or delete a dashboard. | CONFIRMED | `commands --json` has only `dashboards share`. Routes `POST /api/dashboards`, `PUT/DELETE /api/dashboards/:id`. Rows L1, L2, L3, L4, L7. | Large: widgets and layout need a file format. |
| G02 | No command to design, edit, publish, copy, export, import or delete a form. | CONFIRMED | `forms` has only list, versions, restore, access, lint, entries, extract, void-entry. Routes `POST /api/forms`, `POST /api/forms/:id/publish`, `POST /api/forms/:id/duplicate`, `DELETE /api/forms/:id`. Rows I1 to I5, I7, I8. | Large. |
| G03 | No command to submit a form entry, so no lab order from the CLI. | CONFIRMED | No `forms submit`. Route `POST /api/forms/:id/responses`. A lab order is a form (`apps/studio/src/pages/FormCapture.test.tsx:287`). Rows I9, I10. `ingest <file>` loads data but does not use the order form. | Medium. |
| G04 | No command to add, rename or bulk-import terms in a code system. | CONFIRMED | Only `terminology term list`. Routes `POST /api/terminology/systems/:id/terms`, `PUT .../terms/:code`, `POST .../terms/import`. Rows E5, E6. Partial way round: `terminology import resource <CodeSystem.json>` upserts concepts by URL (`packages/terminology/src/loaders/generic.ts:82-93`). Not run. | Small to medium. |
| G05 | No command to create a value set that Studio lists. | CONFIRMED | Only `terminology valueset list` and `expand`. Route `POST /api/terminology/valuesets`. `import resource` saves a ValueSet to the FHIR store (`packages/bootstrap/src/index.ts:1271`), but the list reads table `value_sets` (`packages/db/src/terminology-admin-store.ts:1173`). From code, not run. Row E8. | Small to medium. |
| G06 | No command to map a local term to another code, such as SNOMED. | CONFIRMED | Route `POST /api/terminology/terms/:system/:code/mappings`, no CLI twin. Row F14. Studio has its own bug on this row: SNOMED CT is missing from the list. | Small. |
| G07 | No command to add one test to the catalog. | CONFIRMED | `test-catalog set` only changes an existing test (`packages/cli/src/test-catalog.ts:157`). Route `POST /api/test-catalog`. Way round: a one-row file through `test-catalog import --apply`, which needs a file where the CLI runs. Rows F1, F10. | Small. |
| G08 | No command to set a test's lab name and specimen choices at this lab. | CONFIRMED | `test-catalog enable` covers availability only. Route `PUT /api/test-catalog/:code/lab`. Row F2. | Small. |
| G09 | No command to add or edit one facility. | CONFIRMED | `facilities` has import, list, delete, link-matching. Routes `POST /api/facilities`, `PUT /api/facilities/:id`. Rows G2, G3. Way round: import a one-row file. | Small. |
| G10 | No command to list, import, export, copy, delete, run or configure a workflow. | CONFIRMED | `workflows` has only enable, disable, hosts, map-test, receipts, run-continue. Routes `POST /api/workflows`, `PUT /api/workflows/:id` (webhook secret, mapping), `POST /api/workflows/:id/execute-stream`, `/duplicate`, `/reset`. Rows J1, J5, J6, J7, J9. | Large. |
| G11 | No command to run a query, or to save, rename or delete a saved query. | CONFIRMED | `query` has dataset, export, import, groups. Routes `POST /api/query/run`, `POST /api/custom-queries`, `PUT/DELETE /api/custom-queries/:id`. Rows K1, K2, K3, K5, K6. | Medium. |
| G12 | No command to create a report design or a report library entry. | CONFIRMED | `report-design` has list, publish, versions, delete. `report-def` has list, delete. Routes `POST /api/report-designs`, `POST /api/report-defs`. Rows M5, M7, part of M9. | Large: the designer is visual. |
| G13 | No command to add or change a marketplace registry. | CONFIRMED | `market add <spec> --registry` installs from a registry. It does not add one. Routes `POST /api/marketplace/registries`, `PUT .../:id`. Row O2. | Small. |
| G14 | No command to turn automatic update checks off or on. | CONFIRMED | `packages/cli/src/update.ts:55` prints "update check is disabled (Studio: Settings → General)". Route `PUT /api/settings/update`. Row D4. It is a setting, so AGENTS.md section 6 asks for CLI parity. | Small. |
| G15 | No command to list or read your notifications. | DEFER-YAGNI | Route `POST /api/notifications/read`, no CLI. Row Q3. The notices report job results the CLI already shows (`terminology job`, `pipeline status`). Symptom that would justify it: a demo step that only a notification reports. | Small. |
| G16 | No command to change your own password. | DEFER-YAGNI | Route `POST /api/auth/change-password`, no CLI. Row B1. `user reset-password` covers recovery from the server (row Y12 passed with it). Symptom: a lab whose users have no Studio access. | Small. |
| G17 | No command to browse an ontology hierarchy, its parents and children. | DEFER-YAGNI | `terminology lookup` shows one concept. Rows E1, E2. A demo can show a concept and its details without the tree. Symptom: a demo that must walk the hierarchy. | Medium. |
| G18 | No command to list the members of a role, only a count. | DEFER-YAGNI | `roles show` prints `members=<n>` (`packages/cli/src/roles.ts:36`). Row C11. `user list` shows each user's roles. Symptom: a role with many members. The count is wrong on Keycloak, see K4. | Small. |
| G19 | Language, theme, start page and sidebar need Studio. | REFUTED | `user preferences set <id> <key> <value>` takes `theme, sidebarCollapsed, startPage, language, layout` (`packages/cli/src/user.ts:338`). Rows B3 to B6, C17. | None. |
| G20 | Reference bands and critical limits need Studio. | REFUTED | `test-catalog params <code> --set <file>` writes result parameters. A band holds `criticalLow` and `criticalHigh` (`packages/bootstrap/src/result-params.ts:34-50`). Rows F6, F7, F8. Needs a JSON file. | None. |
| G21 | Clearing workflow run history needs Studio. | REFUTED | `settings danger clear-audit --force` truncates `audit_events` and `workflow_runs` (`packages/bootstrap/src/danger.ts:56`). Row U3. | None. |
| G22 | Turning on the sync live link needs Studio. | REFUTED | `settings sync set liveLink true` (`packages/cli/src/settings.ts:77`). Row R8. | None. |
| K1 | Checklist rows the CLI cannot do or can only partly do. | CONFIRMED | Rows G01 to G18 above. The earlier rough count (about 30 partial, 38 Studio-only) counted checklist rows. This table counts missing commands, so many rows share one gap. The appendix maps each row. | None. |
| K2 | On Keycloak, `user create` writes only OpenLDR's user table, not Keycloak. | CONFIRMED | Without local sign-in it calls `ctx.users.create` (`packages/cli/src/user.ts:107`). Studio calls `ctx.auth.directory.create` (`apps/server/src/users-routes.ts:191`). The directory list asks Keycloak first (`packages/bootstrap/src/user-directory.ts:35`), so the user never shows there. The audit row even says `backend: 'local'` (`user.ts:112`). | Small: call `directory.create` as the route does. |
| K3 | There is no `user delete` command. | DEFER-YAGNI | Not a CLI gap. Nothing in OpenLDR deletes a user. The directory interface has no delete (`packages/ports/src/auth.ts:34-40`), the user store has none (`packages/users/src/store.ts:40-60`), and no `DELETE /api/users/:id` route exists. Deactivate is the designed cleanup. Symptom that would justify it: demo users piling up across webinars. | Medium: audit history points at users. |
| K4 | `roles list` and `user show` read two different role stores. | CONFIRMED | `memberCount` counts table `user_roles` (`packages/db/src/role-store.ts:116-122`). `user show` prints the `users.roles` column (`packages/cli/src/user.ts:46`, `packages/users/src/store.ts:92`). `roles delete` clears only `user_roles` (`role-store.ts:301`). After first sign-in, `user_roles` decides permissions (`apps/server/src/auth-plugin.ts:224-231`). `user set-role` writes only the column (`user.ts:293`, `store.ts:167-168`), so it changes no permission on any install. From code. I did not trace why 3220 showed correct values. | Small to medium. |

## The five gaps that block a webinar demo

Ranked by what an AI is likely to be asked first.

1. **G01 dashboards.** "Make me a dashboard" is the most likely first request. The CLI has
   nothing for it.
2. **G11 query run and save.** "How many requests last month?" needs `query run`. Without it the
   AI cannot answer a data question.
3. **K2 Keycloak user create.** On a Keycloak install the AI makes a user nobody can sign in as,
   and the command reports success.
4. **G02 and G03 forms and lab orders.** Designing a form, publishing it and entering an order
   all need Studio.
5. **G04 and G05 terms and value sets.** The spec names both. The `import resource` way round
   works for terms only, and needs a FHIR file.

K4 comes next: `user set-role` reports success and changes no permission.

## Appendix: checklist rows and the CLI

Left out: section Y, the install and host steps (A1 to A3, N3, R0, V, W, X1, U1, U6, U7), and rows
about Studio itself (sign-in screens, docs, phone view). Each row names the command that covers
it, or the gap ID.

| Row | CLI today |
|-----|-----------|
| A4 | Partly. `auth setup-code` works, but the first admin is made in Studio on purpose (`user.ts:85-89`). |
| A5, B2, C2, C3 | Studio by nature (sign-in screens). |
| A6 | `settings lab set --name`. |
| A7 | `db seed`. |
| A8 | `doctor`. |
| A9 | `login`, `whoami`. |
| B1 | G16. |
| B3 to B6 | `user preferences set` (G19). |
| C1 | `user create` (K2 on Keycloak). |
| C4 | `user assign-role`. Not `user set-role` (K4). |
| C5, C6 | `user deactivate`, `user activate`. |
| C7 | `user reset-password --force`. |
| C8 | `user end-sessions`. |
| C9 | `user key create`, `user key revoke`. |
| C11 | `roles show` (G18). |
| C12, C13, C19 | `roles create`, `roles edit`, `roles delete`, `user assign-role`. |
| C16 to C18 | `layouts set`, `layouts delete`, `user preferences set layout`. |
| D1, D2 | `settings lab set`, `--logo-file` (an empty string clears it). |
| D3 | `update check`. |
| D4 | G14. |
| D5, D6, D10 | `settings numbers set`, `settings validation set`, `settings flags set`. |
| D7, D8 | `data-exposure hide`, `data-exposure show`. |
| D9 | `doctor`, `health`. |
| E1, E2 | Partly. `terminology lookup` (G17). |
| E3, E7 | `terminology lookup`, `terminology expand`. |
| E4 | `terminology system create`. |
| E5, E6 | G04. |
| E8 | G05. |
| E9, E10 | `terminology distribution import`. |
| F1, F10 | G07. `test-catalog loinc-hints` and `result-fields from-loinc` cover the LOINC parts. |
| F2 | G08. |
| F3, F9, F11 | `test-catalog set --test-code`, `--expected-tat`, `--codings`. |
| F4, F5 | `test-catalog list`, `export`, `import`. |
| F6 to F8 | `test-catalog params --set`, `result-fields add` (G20). |
| F12 | `test-catalog map set`, `map match`. |
| F13 | `lab requisitions rebuild`. |
| F14 | G06. |
| G1 | `facilities register-source`. |
| G2, G3 | G09. |
| G4, G5 | `facilities import`. |
| G6 | `facilities link-matching`. Linking a code that differs was not checked. |
| G7 | `users scope`. |
| H1 to H5 | `patients list`, `show`, `identifier-systems set`, `duplicates list`, `dismiss`, `restore`, `export`. |
| I1 to I5, I7, I8 | G02. `forms restore` covers part of I5. |
| I6 | `forms access`. |
| I9, I10 | G03. |
| I11 | Not checked. |
| I12 | `forms void-entry`. Choosing which answers show is a Studio view. |
| J1, J5 to J7, J9 | G10. |
| J2 | The webhook call is a guide command, not the CLI. Saving the mapping is G10. |
| J3 | `patients list --search`. |
| J4 | `workflows receipts list`, `show`. |
| J8 | `ingest`. |
| K1 to K3, K5, K6 | G11. `query groups` covers grouping and group delete. |
| K4, K7 | `query export`, `query import`, `query dataset`. |
| L1 to L4, L7 | G01. |
| L5 | `dashboards share`. |
| L6 | Studio by nature (viewing as another user). |
| M1, M2, M10 | `report run --format --out`. |
| M3 | Studio by nature (spreadsheet view). |
| M4, M11 | `report schedules add`, `run`, `change`, `remove`, `list`. Downloading a saved output was not checked. |
| M5, M7 | G12. |
| M6, M8 | `report-design publish`, `versions`, `report-def delete`. |
| M9 | Partly. `query dataset` covers the dataset. The workbook workflow is G10. |
| N1, N2, N4 | `connectors add`, `update`, `test`, `remove`. |
| O1, O3 to O5, O9, O10 | `market browse`, `install`, `enable`, `disable`, `add --registry`, `rollback`, `remove`. |
| O2 | G13. |
| O6 | `market add` installs it. Turning cards and panels off is a Studio view. |
| O7 | `roles grant`. |
| O8 | `connectors allow`. |
| P1 | Not checked. |
| P2 | `trust add`, `trust remove`. |
| P3 | `workflows hosts add`, `trust unlock`. |
| Q1 | `audit list`. |
| Q2 | `pipeline status`, `pipeline logs`, `db warehouse-status`. |
| Q3 | G15. |
| R1 to R11 | `sync enroll`, `trust add`, `settings sync set`, `sync site`, `sync plan set`, `central approve`, `decline`, `approve-job`, `decline-job`, `sync job ...`, `sync now`, `sync rotate`. |
| S1 to S4 | Already CLI rows. |
| T1, T2 | Studio by nature (docs, phone view). |
| U2 to U4 | `settings danger reset-dashboards`, `clear-audit`, `factory-reset`. |
| U5 | `sync revoke`. |
| X2, X3 | `sync plan set --openldr`, `central approve`. |

## What I did not do

- I ran no command against the dev stack or 3220. K2 and K4 rest on code, plus the brief's report
  of what was seen on the dev stack.
- I did not run `terminology import resource`. G04 and G05 rest on reading the loader and the
  tables it writes.
- I did not check I11, P1, the differing-code link in row G6, or the saved-output download in M4.
- I did not trace why 3220 showed correct role values in K4.
