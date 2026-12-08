# CLI run findings: fix plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the six faults the Dec 8 checklist run through the CLI found.

**Architecture:** Five small fixes, each in the one place both Studio and the CLI already share, and
one translation pass over Studio. No new feature, no migration.

**Tech Stack:** TypeScript, vitest, Kysely, React with i18next.

**Spec:** the verdict table in `docs/testing/cli-run-2026-12.md` is the evidence. The operator chose
"All six, B3 too" on 2026-12-08. The cause of each fault, with file and line, is repeated in each
task below.

## Global Constraints

- Shared logic lives in `@openldr/bootstrap` (or `@openldr/forms`), so the route and the CLI call the same code (AGENTS.md section 6).
- Every user-facing string goes in `apps/studio/src/i18n/en.ts`, `fr.ts` and `pt.ts`. `parity.test.ts` must stay green.
- Docs changes land in en, fr and pt.
- No new migration.
- Every package test script keeps `--maxWorkers=25% --minWorkers=1`.
- Gate: `pnpm turbo run test --force --concurrency=2 --continue` and `pnpm turbo run typecheck --force --concurrency=2`. Never pipe turbo through `tail`.
- Commits: no Co-Authored-By trailer. Commit on `fix/cli-run-findings` only.

## Review Focus

1. A factory reset on a database where a plugin schema holds rows: the plugin rows and the kept app_settings key survive (Task 3 test 2).
2. A sync config change from the CLI while the API is down: the save still succeeds, and the next boot uses it (Task 2 test 4).
3. A Questionnaire file with no `title` and no `name`: Import refuses it with the existing message, not a crash (Task 5 test 3).
4. A list answer of plain strings, of codings, and an empty list in the entries summary (Task 4 tests).
5. The MCP message for a stale session must not print the session or cookie value (Task 1 test 1).

---

### Task 1: The MCP server says why a handed sign-in stopped working

The wrapper hands the session to `openldr mcp` once, when it starts (`install/install.sh:530-534`).
The MCP server passes that copy to every command (`packages/cli/src/mcp/laptop.ts:37`). When you
sign in again, the old copy is refused, `readSession` returns null
(`packages/cli/src/client/credentials.ts:114-122`), and the AI sees "Sign in first". The container
cannot read the host's session file, so the server cannot pick up the new one. Ruling: say so
plainly and tell the person to restart their AI app. Do not move the session file into a folder
the container can read: that changes who can read a person's session.

**Files:**
- Modify: `packages/cli/src/mcp/laptop.ts` (set `OPENLDR_VIA_MCP=1` in each child's env)
- Modify: `packages/cli/src/client/credentials.ts` (`readSession`)
- Modify: `packages/cli/src/client/request.ts` (new constant)
- Test: `packages/cli/src/client/credentials.test.ts`, `packages/cli/src/mcp/laptop.test.ts`
- Docs: `apps/web/src/docs/0.1.8/{en,fr,pt}/ai-access.md`, the "Sign in or out" line

**Interfaces:**
- Produces: `export const MCP_SESSION_STALE = 'This AI connection still holds the sign-in from when it started, and OpenLDR no longer takes it. Restart your AI app to use your new sign-in.'` in `client/request.ts`.

- [ ] **Step 1: Write the failing tests.** In `credentials.test.ts`: `findCredential` with `OPENLDR_SESSION` set, `OPENLDR_VIA_MCP=1`, and a refused refresh rejects with a `CredentialError` whose message is `MCP_SESSION_STALE`, and the message holds no cookie value. Without `OPENLDR_VIA_MCP` it keeps today's behaviour. In `laptop.test.ts`: the spawned child's env has `OPENLDR_VIA_MCP === '1'` and keeps the parent's other variables.
- [ ] **Step 2: Run** `pnpm --filter @openldr/cli test -- credentials laptop`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** `laptop.ts:37` passes `{ ...process.env, OPENLDR_VIA_MCP: '1' }`. In `readSession`, when `handed !== undefined`, the refresh gives null and `env.OPENLDR_VIA_MCP === '1'`, throw `new CredentialError(MCP_SESSION_STALE)`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Docs.** In `ai-access.md` (en, fr, pt), after "The AI uses the sign-in that is already there", add: "It takes that sign-in when your AI app starts. If you sign in again later, restart the AI app." Translate for fr and pt.
- [ ] **Step 6: Commit** `fix(cli): the MCP server says to restart the AI app when its sign-in was replaced`.

### Task 2: A sync setting saved from the CLI takes effect without a restart

The Studio save calls `ctx.syncRuntime.reconcile()` (`apps/server/src/settings-routes.ts:134`).
`openldr settings sync set` runs in its own process and only writes the database
(`packages/cli/src/settings.ts:137-165`), so the running API keeps the old workers. Fix with the
Postgres signal pattern `site-change.ts` already uses.

**Files:**
- Modify: `packages/bootstrap/src/site-change.ts` (channel, announce, listen)
- Modify: `packages/bootstrap/src/index.ts:1797-1798` (listen next to `listenForSiteDecisions`)
- Modify: `packages/cli/src/settings.ts` (`runSettingsSyncSet` announces after a save)
- Test: `packages/bootstrap/src/site-change.test.ts`, `packages/cli/src/settings.test.ts`

**Interfaces:**
- Produces: `SYNC_CONFIG_CHANNEL = 'openldr_sync_config'`; `announceSyncConfigChange(ctx: Pick<AppContext, 'internalDb' | 'logger' | 'siteSignal'>): Promise<void>` (best effort, never throws); `listenForSyncConfigChanges(client: SiteChangeListenClient, origin: string, onChange: () => void, logger: Logger): void` (ignores its own origin, like `listenForSiteDecisions`).

- [ ] **Step 1: Write the failing tests.** (1) `listenForSyncConfigChanges` calls `onChange` once for a notification on the channel from another origin, and not for its own origin or another channel. (2) `announceSyncConfigChange` issues `pg_notify` on `openldr_sync_config` with the origin. (3) It swallows a `pg_notify` failure and logs at debug. (4) In `settings.test.ts`, `runSettingsSyncSet('intervalMinutes', '5', …)` calls the announce once after the save, and a failed announce still returns 0.
- [ ] **Step 2: Run** `pnpm --filter @openldr/bootstrap test -- site-change` and `pnpm --filter @openldr/cli test -- settings`. Expected: FAIL.
- [ ] **Step 3: Implement** the three exports in `site-change.ts`; the listen call in `index.ts` with `onChange = () => void syncRuntime.reconcile().catch((err) => logger.warn({ err }, 'sync: reconcile after a CLI settings change failed'))`; the announce call in `runSettingsSyncSet` after the audit row.
- [ ] **Step 4: Run** the same commands. Expected: PASS.
- [ ] **Step 5: Commit** `fix(sync): a sync setting saved from the CLI reaches the running server`.

### Task 3: Factory reset leaves the database as a fresh install does

Migrations write reference rows: publishers (`012`), code systems and value sets (`014`, `017`,
`069`, `072`, `073`, `075`, `081`, `106`, `137`, `140`), SNOMED links (`143`, `144`, `153`) and role
capabilities (`066`, `140`). `wipeInternalDatabase` truncates them (`danger.ts:32-34`) and
`seedDatabase` does not write them back. So after a reset the FHIR R4 catalog import fails on
`coding_systems_publisher_id_fkey` and Terminology has no publishers. Ruling: rebuild the internal
database from the migrations, the way `db reset` already does (`db-context.ts:81-89`), for the
internal database only, keeping `RESET_KEPT_SETTING_KEYS`.

**Files:**
- Modify: `packages/bootstrap/src/db-context.ts` (new `resetInternal`)
- Modify: `packages/bootstrap/src/index.ts` `dangerFactoryReset` (line 2966)
- Check: other callers of `wipeInternalDatabase` (grep) keep working
- Test: `packages/bootstrap/src/factory-reset.test.ts` (new, pg-mem, set up as other bootstrap tests make a migrated database)

**Interfaces:**
- Produces: `DbContext.resetInternal(): Promise<void>`: reads the kept app_settings rows, runs `migrateAllDown(internalMigrator)` then `internalMigrator.migrateToLatest()`, puts the kept rows back. Never touches the external store.

- [ ] **Step 1: Write the failing tests.** (1) On a freshly migrated internal database, count rows in `publishers`, `coding_systems`, `value_sets`, `role_capabilities`. Add a user publisher and a dashboard. Run `dangerFactoryReset`. The four counts equal the fresh counts, the user publisher and dashboard are gone, and `seedFhirValueSetCatalog` imports more than 0 sets with no warning. (2) A kept app_settings key (`PLUGIN_PATIENT_REF_KEY`) has the same value after the reset. (3) The external store's tables are untouched.
- [ ] **Step 2: Run** `pnpm --filter @openldr/bootstrap test -- factory-reset`. Expected: FAIL on the publisher count (0).
- [ ] **Step 3: Implement** `resetInternal` and call it in `dangerFactoryReset` in place of `wipeInternalDatabase`. Keep the reseed steps after it. If pg-mem cannot run a migration's `down`, ledger a ruling naming it; do not skip the test.
- [ ] **Step 4: Run** the same command, then the whole bootstrap suite. Expected: PASS.
- [ ] **Step 5: Commit** `fix(settings): factory reset rebuilds reference data from the migrations`.

### Task 4: A list answer shows in the entries summary

`displayValue` returns null for any array (`packages/forms/src/entry-fields.ts:98-108`). Tests is a
multiple reference (`examples/forms/lab-order.form.json:35-36`), so a flagged Tests field never shows.

**Files:**
- Modify: `packages/forms/src/entry-fields.ts` (`summaryValue`)
- Test: `packages/forms/src/entry-fields.test.ts`

- [ ] **Step 1: Write the failing tests** on `entryValuesOf`: a flagged field with `[{code:'HIV-VL',display:'HIV viral load'},{code:'CD4',display:'CD4 count'}]` gives `value: 'HIV viral load, CD4 count'`; `['a','b']` gives `'a, b'`; an empty list gives no summary item; a joined value longer than `SUMMARY_VALUE_MAX` is cut to it.
- [ ] **Step 2: Run** `pnpm --filter @openldr/forms test -- entry-fields`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `summaryValue`, an array maps each item through `displayValue`, drops nulls, joins with `', '`, cuts to `SUMMARY_VALUE_MAX`, and gives null when nothing is left.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `fix(forms): the entries list shows answers that hold several values`.

### Task 5: Import takes the Questionnaire file Export writes

Export writes a FHIR Questionnaire (`packages/bootstrap/src/form-admin.ts:89`). Import, in Studio
and the CLI, calls `formCreateFromImport` (`packages/forms/src/form-input.ts:47`), which needs a
`.form.json` with `name`. `fromQuestionnaire` already exists (`packages/forms/src/from-questionnaire.ts:59`).

**Files:**
- Modify: `packages/forms/src/form-input.ts`
- Test: `packages/forms/src/form-input.test.ts`
- Docs: `apps/studio/src/docs/0.1.8/{en,fr,pt}/forms.md`, "Import a form from a file"

- [ ] **Step 1: Write the failing tests.** (1) `formCreateFromImport(toQuestionnaire(schema))` for a schema with a title gives an input whose `name` is the Questionnaire's `title` and whose fields equal the original's. (2) With no `title` but a `name`, it uses `name`. (3) With neither it gives null. (4) A `.form.json` imports as before.
- [ ] **Step 2: Run** `pnpm --filter @openldr/forms test -- form-input`. Expected: FAIL.
- [ ] **Step 3: Implement.** When `raw.resourceType === 'Questionnaire'`, build the input from `fromQuestionnaire(raw)` with `name = title ?? name`. Otherwise keep the current path.
- [ ] **Step 4: Run** the same command and `pnpm --filter @openldr/cli test -- forms-admin`. Expected: PASS.
- [ ] **Step 5: Docs.** In `forms.md` (en, fr, pt): "Use this to add a form from a `.form.json` file, or from the file Export saves."
- [ ] **Step 6: Commit** `fix(forms): import a form from the Questionnaire file that Export saves`.

### Task 6: A guard test for English text typed into Studio pages

**Files:**
- Create: `apps/studio/src/i18n/no-literal-text.test.ts`

- [ ] **Step 1: Write the test.** It walks `apps/studio/src` `.tsx` files (not tests, not `docs/`, not `i18n/`) and finds literal text: a JSX text node starting with a capital and three or more letters, and `placeholder|aria-label|title|label="..."` starting with a capital. An `ALLOWED` set holds names that are not words to translate (`OpenLDR`, `LOINC`, `SNOMED CT`, `FHIR`, `SQL`, `CSV`, `JSON`, `PDF`, `XLSX`, `ICD-10`, `UCUM`). A `NOT_YET` list holds every file that has such text today. The test fails if a file outside `NOT_YET` has literal text, or a file in `NOT_YET` has none (so the list only shrinks).
- [ ] **Step 2: Run** `pnpm --filter @openldr/studio test -- no-literal-text`. Expected: PASS with about 85 files in `NOT_YET`. Remove one file from `NOT_YET` by hand, check it FAILS, then put it back.
- [ ] **Step 3: Commit** `test(studio): catch English text typed into a page`.

### Tasks 7 to 10: Move each area's text into the three languages

One task per area, in this order. Each moves every literal string in its files to i18n keys under
the area's namespace, adds French and Portuguese, removes the files from `NOT_YET`, and commits on
its own as `fix(studio): translate <area> into French and Portuguese`.

- **Task 7, Terminology:** `pages/Terminology.tsx`, `terminology/**`.
- **Task 8, Workflows:** `workflows/**`.
- **Task 9, Dashboard and admin pages:** `dashboard/**`, `pages/Audit.tsx`, `pages/Users.tsx`, `pages/Docs.tsx`, `pages/FormCapture.tsx`.
- **Task 10, everything left:** the rest of `NOT_YET`, so the list ends empty. Then remove "Some feature pages still contain English text." from `apps/studio/src/docs/0.1.8/{en,fr,pt}/user-preferences.md`.

Steps for each:

- [ ] **Step 1:** Remove the area's files from `NOT_YET`. Run `pnpm --filter @openldr/studio test -- no-literal-text`. Expected: FAIL, naming those files.
- [ ] **Step 2:** Move the strings into `en.ts`, `fr.ts`, `pt.ts` and use `t()`. Toast and error text written in code in those files moves too, though the guard does not see it.
- [ ] **Step 3:** Run `pnpm --filter @openldr/studio test`. Expected: PASS, including `parity.test.ts` and the area's own tests (change a test only where it matched English text that now comes from a key).
- [ ] **Step 4:** Commit.

### Task 11: Check, then hand over

- [ ] **Step 1:** Run the full gate (Global Constraints). Expected: every package green. Grep the output for `Test timed out`, `out of memory` and `VirtualAlloc` before reading a failure as a regression.
- [ ] **Step 2:** Check B3 on the dev Studio (5173) in French and Portuguese at 1280 and 375 wide: Terminology, Workflows, Users, Audit, the Dashboard editor. Screenshots go to the screenshot Artifact page. Say that the MCP and R11 fixes need an install (Docker wrapper, two processes), which this check does not cover.
- [ ] **Step 3:** Ask the operator to approve the merge. After the merge, run `pnpm make:changelog` and commit `apps/web/src/landing/changelog.json`.
