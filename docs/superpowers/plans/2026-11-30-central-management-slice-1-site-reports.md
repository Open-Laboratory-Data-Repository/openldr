# Central management slice 1: sites report to central. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each enrolled site sends central a short report on its sync timer. Central's Sites page,
the CLI and a sheet show each site's version, install kind, plugins, sync state, free disk and
when it last reported, with a health badge.

**Architecture:** The site builds a `SiteReport` and posts it to a new machine route,
`POST /api/sync/report`, scoped by `sitePrincipal` like the other sync routes. Central keeps the
latest report per site in one table. A bootstrap function joins it with `sync_sites` and works out
health. A Fastify route, the CLI and Studio all read that one function. On the site, a small drain
worker sends the report. The sync runtime starts it in every sync mode.

**Tech Stack:** TypeScript, Fastify, Kysely (Postgres, pg-mem in tests), Vitest, React with
shadcn/ui, react-i18next.

**Spec:** `docs/superpowers/specs/2026-11-30-central-management-design.md` (slice 1, plus "How the
link works" and the `central.manage` call under "Approval at the site").

## Global Constraints

- Sites always call out. Central never calls a site.
- A report failure must never fail, delay or change the outcome of a sync cycle.
- A central older than the site answers 404. The site skips the report quietly until the next cycle.
- "Not heard from": no report for longer than three of the site's own intervals.
- Capability `central.manage` guards the site reports at central. The built-in administrator role
  holds it.
- No product-specific code in core (AGENTS.md section 8). Plugins appear by id and version only.
- Studio rules (AGENTS.md section 5): actions in a `⋯` menu, sheets not dialogs, label left and
  value right, `StripedEmpty` and `LoadingState`, pagination on every table, `h-dvh` never
  `h-screen`.
- Every user-facing string in en, fr and pt. A missing key renders as literal braces.
- Migration numbers are strict. Before Task 2, check unmerged branches for `147_` and take the next
  free number.
- Commits: no `Co-Authored-By` trailers (AGENTS.md section 9). Commit per task on this branch. Do
  not merge or push without the operator.
- Test gate: `pnpm turbo run test --force --concurrency=2 --continue` and
  `pnpm turbo run typecheck --force --concurrency=2`. Never pipe turbo through `tail`.

## Review Focus

1. **A site clock that is wrong.** Staleness must use central's receive time, not the site's
   `reportedAt`. Test in Task 4: a report with `reportedAt` a year ahead, received 2 hours ago with
   a 15-minute interval, reads `not-heard-from`.
2. **A central older than the site.** A 404 from `/api/sync/report` logs once at debug level and
   leaves sync alone. Test in Task 6.
3. **A hostile or oversized report.** A bad shape, more than 500 bundles, or a body over 256 KB
   gets refused and is never stored. Tests in Tasks 1 and 3.
4. **A report that throws while being built**, for example `statfs` on a missing folder. The cycle
   still returns `drained` and sync runs on. Test in Task 6.
5. **A revoked site.** Its token is refused, as on the other sync routes, and nothing is stored.
   Test in Task 3.

---

### Task 1: The report's wire shape and its parser

**Files:**
- Create: `packages/sync/src/site-report.ts`
- Create: `packages/sync/src/site-report.test.ts`
- Modify: `packages/sync/src/index.ts` (export the new module)

**Interfaces:**
- Produces:

```ts
export type InstallKind = 'desktop' | 'launcher' | 'server';
export interface SiteReportDirection {
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastError: string | null;
}
export interface SiteReportBundle {
  id: string;
  version: string;
  type: 'plugin' | 'content-pack' | 'form-template';
  status: string; // 'enabled' | 'disabled' | a pack's install status
}
export interface SiteReport {
  reportedAt: string;          // ISO, site clock, shown only
  version: string;             // CE_VERSION at the site
  installKind: InstallKind;
  intervalMinutes: number;     // the site's sync interval, 1..1440
  bundles: SiteReportBundle[]; // max 500
  sync: {
    mode: 'push' | 'pull' | 'bidirectional';
    push: SiteReportDirection | null;
    pull: SiteReportDirection | null;
    pendingPush: number;
    oldestPendingAt: string | null;
    quarantined: number;
    divergences: number;
  };
  diskFreeBytes: number | null; // null when the site has no local data folder
}
export const SITE_REPORT_MAX_BUNDLES = 500;
export const SITE_REPORT_MAX_BYTES = 262_144;
export function parseSiteReport(raw: unknown): SiteReport | null;
```

- [ ] **Step 1: Write the failing tests** in `site-report.test.ts`:
  - `parses a full report`: the result deep-equals the input.
  - `rejects a non-object`, `rejects an unknown installKind`, `rejects intervalMinutes 0 and 1441`,
    `rejects 501 bundles`, `rejects a negative pendingPush`, `rejects a lastError over 2000 chars`:
    each returns `null`.
  - `drops unknown keys`: an extra top-level `foo` is not in the result.
  - `accepts null push, pull, oldestPendingAt and diskFreeBytes`.
- [ ] **Step 2: Run** `pnpm --filter @openldr/sync test -- site-report`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `parseSiteReport` as a hand-written check in the style of
  `parseReleaseManifest` (`packages/core/src/release-manifest.ts`). Return `null` on any bad field.
  Build a fresh object so unknown keys drop. Ids, versions and status over 200 chars, or a
  `lastError` over 2000 chars, fail the parse.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sync): the site report and its parser`.

### Task 2: Central stores the latest report per site

**Files:**
- Create: `packages/db/src/migrations/internal/147_sync_site_reports.ts` (number per Global
  Constraints)
- Modify: `packages/db/src/migrations/internal/index.ts`
- Modify: `packages/db/src/schema/internal.ts` (table type and the `InternalSchema` entry)
- Create: `packages/db/src/sync-site-report-store.ts`, `packages/db/src/sync-site-report-store.test.ts`
- Modify: `packages/db/src/index.ts` (export)
- Modify: `packages/bootstrap/src/index.ts`: create the store next to `syncSiteCursors` (line
  1759), add `syncSiteReports` to `AppContext` (near line 580) and to the returned object (near
  line 2397).

**Interfaces:**
- Consumes: `SiteReport` (Task 1), at the bootstrap boundary only.
- Produces:

```ts
// table sync_site_reports: site_id text primary key, report jsonb not null,
// received_at timestamptz not null default now()
export interface SyncSiteReportRow { siteId: string; report: unknown; receivedAt: Date }
export interface SyncSiteReportStore {
  put(siteId: string, report: unknown): Promise<void>; // overwrite, received_at = now()
  get(siteId: string): Promise<SyncSiteReportRow | undefined>;
  list(): Promise<SyncSiteReportRow[]>;
}
export function createSyncSiteReportStore(db: Kysely<InternalSchema>): SyncSiteReportStore;
// AppContext gains: syncSiteReports: SyncSiteReportStore
```

`@openldr/db` does not import `@openldr/sync`, so `report` is `unknown` here. Bootstrap casts it
to `SiteReport` after running `parseSiteReport` on read (Task 4).

- [ ] **Step 1: Write the failing tests**: `put then get returns the report`, `a second put
  overwrites and moves receivedAt forward`, `list returns one row per site`, `get of an unknown
  site is undefined`. Use the pg-mem helper the cursor store test uses.
- [ ] **Step 2: Run** `pnpm --filter @openldr/db test -- sync-site-report-store`. Expected: FAIL.
- [ ] **Step 3: Write the migration** in the style of `057_sync_site_cursors.ts` (public schema,
  `down` drops the table), the schema type, and the store with an `onConflict('site_id')` update
  that sets `report` and `received_at = now()`.
- [ ] **Step 4: Run** the store test and `pnpm --filter @openldr/db test -- migrations`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): central keeps each site's latest report`.

### Task 3: The report route at central

**Files:**
- Modify: `apps/server/src/sync-routes.ts` (new route after `/api/sync/pull`)
- Modify: `apps/server/src/sync-routes.test.ts`

**Interfaces:**
- Consumes: `parseSiteReport`, `SITE_REPORT_MAX_BYTES` (Task 1); `ctx.syncSiteReports.put` (Task 2).
- Produces: `POST /api/sync/report`. 204 on success, 400 `{ error: 'invalid report' }`, 413 over
  the size cap, 401 or 403 from `sitePrincipal`.

- [ ] **Step 1: Write the failing route tests**, following the existing pull tests' setup:
  - `stores a valid report for the token's site`: 204, and `put` gets the token's site id.
  - `refuses a bad report with 400 and stores nothing`.
  - `refuses a body over 256 KB with 413`: the route's `bodyLimit` is `SITE_REPORT_MAX_BYTES`.
  - `refuses no token with 401`, and `refuses a revoked site's token` as the pull tests do.
  - `a site id inside the body is ignored`: the stored row uses the token's site id.
- [ ] **Step 2: Run** `pnpm --filter @openldr/server test -- sync-routes`. Expected: FAIL.
- [ ] **Step 3: Implement** the route: `sitePrincipal`, parse, `put`, `return reply.code(204).send()`.
  Keep the return/await `reply.send` rule the server lint enforces.
- [ ] **Step 4: Run** the tests and `pnpm --filter @openldr/server lint`. Expected: PASS, no lint errors.
- [ ] **Step 5: Commit** `feat(sync): central takes a report from each site`.

### Task 4: The `central.manage` right, health rules and the read routes

**Files:**
- Modify: `packages/rbac/src/catalog.ts` (new group `central` after the Sync group)
- Modify: `packages/rbac/src/catalog.test.ts`, `packages/db/src/role-store.test.ts`,
  `packages/rbac/src/data-scope.test.ts`, as commit `d115bd9ee` did for `network.manage`
- Create: `packages/bootstrap/src/site-health.ts`, `packages/bootstrap/src/site-health.test.ts`
- Modify: `packages/bootstrap/src/index.ts` (export)
- Modify: `apps/server/src/settings-routes.ts` (new routes next to `/api/settings/sync/sites`, line 338)
- Modify: `apps/server/src/settings-sync-routes.test.ts`

**Interfaces:**
- Consumes: `listSites(ctx)` (`packages/bootstrap/src/enrollment.ts:196`), `ctx.syncSiteReports`,
  `parseSiteReport` (Task 1).
- Produces:

```ts
// catalog entry
{ key: 'central.manage', group: 'central', label: 'Manage sites from central',
  description: "See each enrolled site's report, and later its plan and jobs." }

export type SiteHealth = 'ok' | 'warning' | 'not-heard-from' | 'never';
export interface SiteHealthRow {
  siteId: string;
  name: string | null;
  status: string;              // sync_sites.status
  health: SiteHealth;
  receivedAt: string | null;   // central clock, ISO
  report: SiteReport | null;   // null when none, or when the stored one no longer parses
}
export function siteHealth(report: SiteReport | null, receivedAt: Date | null, now: Date): SiteHealth;
export async function listSiteHealth(ctx: AppContext, now?: Date): Promise<SiteHealthRow[]>;
export async function getSiteHealth(ctx: AppContext, siteId: string, now?: Date): Promise<SiteHealthRow | undefined>;
```

Health rules, in order:
1. No report: `never`.
2. `now - receivedAt` over `3 * intervalMinutes`: `not-heard-from`.
3. A direction whose `lastErrorAt` is later than its `lastSuccessAt`, or `quarantined > 0`, or
   `divergences > 0`: `warning`.
4. Otherwise `ok`.

Routes, both guarded by `central.manage`:
- `GET /api/settings/sync/site-health` returns `SiteHealthRow[]`.
- `GET /api/settings/sync/site-health/:siteId` returns one row, or 404.

- [ ] **Step 1: Write the failing tests**:
  - Catalog: `central.manage` is in the catalog, and the administrator preset holds it after
    `seedSystemRoles`.
  - `siteHealth`: `never` for null; `ok` at 44 minutes with a 15-minute interval;
    `not-heard-from` at 46 minutes; `not-heard-from` when `reportedAt` is a year ahead but
    `receivedAt` is 2 hours old (Review Focus 1); `warning` for a pull error newer than its
    success; `warning` for `quarantined: 1`; `ok` for an error older than the last success.
  - `listSiteHealth`: a revoked site with no report lists as `never` with `status: 'revoked'`.
  - Routes: 403 without `central.manage`, 200 with it, 404 for an unknown site id.
- [ ] **Step 2: Run** `pnpm --filter @openldr/rbac test`, `pnpm --filter @openldr/bootstrap test -- site-health`
  and `pnpm --filter @openldr/server test -- settings-sync-routes`. Expected: FAIL.
- [ ] **Step 3: Implement** the catalog entry, `site-health.ts` and the two routes.
- [ ] **Step 4: Run** the same commands. Expected: PASS.
- [ ] **Step 5: Commit** `feat(central): site health for IT at central`.

### Task 5: Each install knows its kind

**Files:**
- Modify: `packages/config/src/schema.ts` (new `OPENLDR_INSTALL_KIND`)
- Modify: `apps/standalone/src/environment.ts` (input field and env line), its call sites at
  `apps/standalone/src/commands.ts:670` and `:1092`, and `environment.test.ts`
- Modify: `apps/desktop/src/launcher.ts:112` (`launcherEnv`) and `launcher.test.ts`

**Interfaces:**
- Produces: config `OPENLDR_INSTALL_KIND: z.enum(['desktop', 'launcher', 'server']).default('server')`.
  `EnvironmentInput.installKind: 'desktop' | 'launcher'`. `buildEnvironment` writes
  `OPENLDR_INSTALL_KIND`. `commands.ts` passes `'desktop'` when
  `process.env.OPENLDR_INSTALL_KIND === 'desktop'`, else `'launcher'`. `launcherEnv` sets
  `OPENLDR_INSTALL_KIND: 'desktop'`.

Docker installs set nothing and read `server`.

- [ ] **Step 1: Write the failing tests**: config defaults to `server` and refuses `foo`;
  `buildEnvironment` writes the kind it is given; `launcherEnv` returns
  `OPENLDR_INSTALL_KIND: 'desktop'` and keeps the rest of `base`.
- [ ] **Step 2: Run** `pnpm --filter @openldr/config test`, `pnpm --filter @openldr/standalone test -- environment`
  and `pnpm --filter @openldr/desktop test -- launcher`. Expected: FAIL.
- [ ] **Step 3: Implement** the three changes.
- [ ] **Step 4: Run** the same commands. Expected: PASS.
- [ ] **Step 5: Commit** `feat(config): each install says whether it is the desktop app, the launcher or a server`.

### Task 6: The site builds and sends its report

**Files:**
- Create: `packages/bootstrap/src/site-report-sender.ts`, `packages/bootstrap/src/site-report-sender.test.ts`
- Modify: `packages/bootstrap/src/sync-runtime.ts` (optional `buildReport`) and `sync-runtime.test.ts`
- Modify: `packages/bootstrap/src/index.ts`: wire `buildReport` into `createSyncRuntime`, next to
  `buildPull` (around line 1875)

**Interfaces:**
- Consumes: `SiteReport` (Task 1), config `OPENLDR_INSTALL_KIND` (Task 5), `CE_VERSION`,
  `ctx.plugins.list()`, `ctx.marketplaceForms.list()`, `ctx.marketplacePacks.list()` (shapes as in
  `apps/server/src/marketplace-routes.ts:89-126`), the sync handle's `status()`,
  `listQuarantine()` and `listDivergences()`, and `createDrainWorker` (`drain-worker.ts`).
- Produces:

```ts
export interface SiteReportSources {
  version: string;
  installKind: InstallKind;
  intervalMinutes: number;
  listBundles(): Promise<SiteReportBundle[]>;
  syncState(): Promise<SiteReport['sync']>;
  diskFreeBytes(): Promise<number | null>; // fs.promises.statfs(BLOB_DIR) when BLOB_ADAPTER=fs, else null
  now(): Date;
}
export async function buildSiteReport(src: SiteReportSources): Promise<SiteReport>;
export function createSiteReportRunner(deps: {
  build: () => Promise<SiteReport>;
  post: (report: SiteReport, token: string) => Promise<void>; // throws an error with `status` on HTTP failure
  getToken: () => Promise<string>;
  logger: Logger;
}): { runCycle(): Promise<CycleResult> };
// SyncRuntimeDeps gains: buildReport?: (cfg: SyncConfig) => Promise<{ worker: RuntimeWorker }>;
```

`oldestPendingAt` is the earliest `change_log.recorded_at` above the `sync-push` cursor, or null.
When one source fails inside `buildSiteReport`, that field gets its empty value (`[]`, `null` or
0) and a warn log. It never throws.

- [ ] **Step 1: Write the failing tests**:
  - `buildSiteReport` fills every field from the sources, and the result passes `parseSiteReport`.
  - `a statfs failure gives diskFreeBytes null` (Review Focus 4).
  - Runner: `posts the built report and returns drained`; `a 404 logs once at debug and returns
    drained, and a second 404 logs nothing new` (Review Focus 2); `a token failure returns
    drained`; `a build that throws returns drained` (Review Focus 4).
  - Runtime: `starts the report worker in push, pull and bidirectional modes`; `stops it on a
    reconcile to disabled`; `no buildReport given changes nothing`, so the existing tests stay green.
- [ ] **Step 2: Run** `pnpm --filter @openldr/bootstrap test -- site-report-sender sync-runtime`. Expected: FAIL.
- [ ] **Step 3: Implement** the sender and the runtime change. The worker uses `createDrainWorker`
  with `label: 'site report'` and the sync interval. In `index.ts`, `post` uses the same
  `postJson` and token provider as `buildPull` (`makeShared(syncCfg)`).
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sync): each site reports to central on its sync timer`.

### Task 7: CLI

> **Changed while building (2026-11-30, agreed with Codex):** `sync list` stays as it was. It needs
> only `sync.manage`, and adding report columns would show site reports to people without
> `central.manage`. Instead there are two new commands, both needing `central.manage`:
> `openldr sync health [--json]` (the table below) and `openldr sync site <siteId> [--json]`.
> Plain-text output escapes line breaks and control characters from the site. A receive time with
> no readable report prints "the last report could not be read; the next one replaces it".

**Files:**
- Modify: `packages/cli/src/sync.ts` (`sync list` columns and a new `sync site <id>`) and
  `packages/cli/src/sync.test.ts`
- Modify: `packages/cli/src/index.ts` and `packages/cli/src/command-list.ts`, where commands are
  registered

**Interfaces:**
- Consumes: `listSiteHealth`, `getSiteHealth` (Task 4).
- Produces: `openldr sync list` adds the columns `health`, `version`, `kind` and `last report`.
  `openldr sync site <siteId> [--json]` prints the row with its report, or exits 1 with
  `site not found: <siteId>`.

- [ ] **Step 1: Write the failing tests**: the list output has the four new column heads and a
  row's values; `sync site` prints version, kind, plugins and health; `--json` prints the
  `SiteHealthRow`; an unknown id exits 1 with the message above.
- [ ] **Step 2: Run** `pnpm --filter @openldr/cli test -- sync`. Expected: FAIL.
- [ ] **Step 3: Implement** both, with the existing table formatter in `format.ts`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(cli): site health in sync list and sync site`.

### Task 8: Studio Sites page and report sheet

**Files:**
- Modify: `apps/studio/src/api.ts` (near `fetchSites`, line 646)
- Modify: `apps/studio/src/pages/settings/Sites.tsx` and `Sites.test.tsx`
- Create: `apps/studio/src/pages/settings/SiteReportSheet.tsx` and `SiteReportSheet.test.tsx`
- Modify: `apps/studio/src/i18n/en.ts`, `fr.ts` and `pt.ts`

**Interfaces:**
- Consumes: the two routes from Task 4.
- Produces: `fetchSiteHealth(): Promise<SiteHealthRow[]>` and
  `fetchSiteHealthOne(siteId: string): Promise<SiteHealthRow>` in `api.ts`. `SiteHealthRow` and
  `SiteReport` are declared there as plain types, the way `SyncSiteRow` is at `api.ts:624`.

Behaviour:
- When the user holds `central.manage`, the Sites table gains the columns Health (a badge),
  Version and Last report (relative time). Without it, the page is as today.
- Badge text: Healthy, Needs a look, Not heard from, Never reported.
- The row's `⋯` menu gains **View report**, which opens `SiteReportSheet`. It shows, label left:
  version, install kind, sync mode, last push, last pull, waiting to send (with the oldest age),
  quarantined, divergences, free disk and reported at. Below them, a paginated table of plugins
  and packs: id, version, type, status. A site with no report shows `StripedEmpty` with "This
  site has not reported yet."
- Free disk shows in GB with one decimal.

- [ ] **Step 1: Write the failing tests**: the columns show with `central.manage` and not without;
  each of the four badge texts renders for its health; **View report** opens the sheet with the
  version and a plugin row; a `never` row's sheet shows the empty state; the plugins table has
  pagination.
- [ ] **Step 2: Run** `pnpm --filter @openldr/studio test -- Sites SiteReportSheet`. Expected: FAIL.
- [ ] **Step 3: Implement** the API calls, the columns and the sheet (copy the sheet shell from
  `forms-builder/FieldEditorSheet.tsx`), with every string in en, fr and pt.
- [ ] **Step 4: Run** the same command and `pnpm --filter @openldr/studio typecheck`. Expected: PASS.
- [ ] **Step 5: Mobile check.** Open the Studio preview, sign in as an administrator, and open
  Sites at `resize_window` 375x812. Open a report sheet. Expected: no sideways scroll, and the
  `⋯` menu is reachable. Take a screenshot for the operator. Say that only a real phone can
  confirm bottom-edge layout.
- [ ] **Step 6: Commit** `feat(studio): site health and reports on the Sites page`.

### Task 9: Docs in en, fr and pt

**Files:**
- Modify: `apps/studio/src/docs/0.1.8/{en,fr,pt}/sync.md`: a new section "See each site's health",
  following `apps/studio/src/docs/HOW-TO-TEMPLATE.md`
- Modify: `apps/web/src/docs/0.1.8/{en,fr,pt}/lab-setups.md`: one line under "What stays the same
  in every setup" saying that a site with sync on reports its version and health to central

The in-app section covers who can see it (`central.manage`), where (Settings > Sites), what each
badge means and its rule in plain words, what **View report** shows, and the CLI commands
`openldr sync list` and `openldr sync site <id>`. It says that a site sends its report only while
sync is on.

- [ ] **Step 1: Write** the en text, then fr and pt with the same headings.
- [ ] **Step 2: Run** `pnpm --filter @openldr/studio test -- docs` and `pnpm --filter @openldr/web test`.
  Expected: PASS, including the docs registry and link checks.
- [ ] **Step 3: Commit** `docs: site health at central, in en, fr and pt`.

### Task 10: Gate and a two-install check

- [ ] **Step 1: Run the full gate** (Global Constraints). Expected: every package green. Grep the
  output for `out of memory`, `VirtualAlloc` and `Test timed out` before reading a failure as a
  regression.
- [ ] **Step 2: Ask the operator** before the live check. This branch is not on the dev stack, so
  it needs its own two installs, a central and a site, on free ports. Not 3000, 3100 or 3443.
- [ ] **Step 3: Live check**, on the operator's yes. Enrol the site at central, turn sync on at
  the site with a 1-minute interval, and wait 2 minutes. Expected: `openldr sync site <id>` at
  central shows the site's version, `launcher`, its plugins and health `ok`. Stop the site and
  wait 4 minutes. Expected: `not-heard-from`.
- [ ] **Step 4: Report** what passed, with the command output, and what was not shown: the desktop
  kind on a real Windows PC, and a Docker server reporting `server`.
- [ ] **Step 5: After the operator merges to main**, run `pnpm make:changelog` and commit
  `apps/web/src/landing/changelog.json`.
