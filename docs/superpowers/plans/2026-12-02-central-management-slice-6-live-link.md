# Central management slice 6: live link. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A site that turns on "Keep a live link to central" gets a new plan or job from central within seconds, not at its next sync cycle.

**Architecture:** The site holds `POST /api/sync/plan` open with `wait: true`. Central answers at once when it has a newer plan. Otherwise it parks the call for up to 50 seconds on an in-memory list of waiting sites. A plan save or a new job for that site wakes it. The answer only wakes the site. The site then runs its existing plan-and-jobs cycle, so no plan or job logic is copied. A plan or job saved by the CLI runs in another process, so the wake also goes through Postgres `NOTIFY`.

**Tech Stack:** Fastify, Kysely, `pg` LISTEN/NOTIFY, Vitest, React with shadcn `Switch`.

**Spec:** `docs/superpowers/specs/2026-11-30-central-management-design.md`, section "Slice 6: live link", plus "How the link works" and "Definition of done for each slice".

## Global Constraints

- Same calls, same approval. Nothing here applies a plan or runs a job. Both still wait for a site admin.
- Sites work offline. The live link is off by default. With it on or off, a site with no central keeps working, and the sync timer still runs the plan cycle.
- Sites always call out. Central never opens a connection to a site.
- No migration. The setting is one more `app_settings` key, `sync.live_link`.
- No product-specific code in core.
- Five places (AGENTS.md section 6): Studio UI with mobile view, CLI parity, docs in en/fr/pt (in-app and web), changelog after merge.
- No em dashes in new writing. Run `unslop` over docs and copy.

**Decided by the builder (the spec left these open):**
- Hold time: **50 seconds** (`LIVE_LINK_HOLD_MS = 50_000`). Our nginx allows 120 s (`deploy/nginx/openldr.conf.template:56`), but many site networks and proxies cut idle calls at 60 s. 50 s stays under both.
- At least **5 seconds** between two live calls from one site (`LIVE_LINK_MIN_GAP_MS = 5_000`).
- After a failed call the site waits 30 s, then doubles each failure, at most 5 minutes (`LIVE_LINK_BACKOFF_MS = 30_000`, `LIVE_LINK_BACKOFF_MAX_MS = 300_000`).
- One waiting call per site at central. A second call from the same site answers the first at once as "no change".
- The Postgres channel is `central_site_changes`, payload the site id. It gets its own `pg.Client`, because the projection worker reacts to every notification on its client (`packages/bootstrap/src/projection-worker.ts:43-45`).

## Review Focus

1. **An older central ignores `wait`** and answers at once. The site must not loop a call every 5 seconds forever. Expected: no `live: true` in the answer, so the site logs once and stops the live loop until the next settings change. Test in Task 4.
2. **Central restarts while sites wait.** Every held call fails at once. Expected: each site backs off from 30 s, and central's shutdown is not delayed by held calls. Tests in Tasks 1, 3 and 4.
3. **A plan saved from the CLI** (its own process) must wake the waiting site. Expected: the `NOTIFY` reaches the server's listen client and wakes it. Test in Task 2 with a fake client; the live check in Task 7 proves it on Postgres.
4. **A site restarts while its old call is still held at central.** Expected: the old call is answered "no change", and only the new one waits. Test in Task 1.
5. **The admin turns the live link off.** Expected: the in-flight call is cancelled, and no live call is made after that. Test in Task 4.

---

### Task 1: Central list of waiting sites

**Files:**
- Create: `packages/bootstrap/src/site-signal.ts`
- Test: `packages/bootstrap/src/site-signal.test.ts`
- Modify: `packages/bootstrap/src/index.ts` (export; add `siteSignal` to `AppContext`, built once in `createAppContext`; call `siteSignal.closeAll()` in `close()`)

**Interfaces:**
- Produces:
  - `export const LIVE_LINK_HOLD_MS = 50_000`
  - `export interface SiteSignal { wait(siteId: string, ms: number, abort?: AbortSignal): Promise<boolean>; notify(siteId: string): void; closeAll(): void; waiting(): number }`
  - `export function createSiteSignal(): SiteSignal`
  - `AppContext.siteSignal: SiteSignal`

`wait` resolves `true` when `notify(siteId)` is called, `false` on timeout, abort, `closeAll()`, or a newer `wait` for the same site. It clears its timer in every case. `notify` for a site with no waiter does nothing. `waiting()` is for tests and logs.

- [ ] **Step 1: Write the failing tests** (fake timers)
  - `wait resolves true when notified` : `notify('a')` before 50 s gives `true`.
  - `wait resolves false at the timeout` : advance `LIVE_LINK_HOLD_MS` gives `false`, and `waiting()` is 0.
  - `notify for another site does not wake` : `notify('b')` leaves `a` waiting.
  - `a second wait for the same site ends the first` : first gives `false`, second still waits, `waiting()` is 1.
  - `abort ends the wait` : `AbortController.abort()` gives `false`.
  - `closeAll ends every wait` : two sites, both `false`, `waiting()` is 0.
- [ ] **Step 2:** `pnpm --filter @openldr/bootstrap exec vitest run src/site-signal.test.ts` fails with "cannot find module".
- [ ] **Step 3:** Implement with a `Map<string, (woke: boolean) => void>`.
- [ ] **Step 4:** Same command passes, 6 tests.
- [ ] **Step 5:** Wire into `AppContext` and `close()`. `pnpm --filter @openldr/bootstrap typecheck` exits 0.
- [ ] **Step 6: Commit** `feat(central): a list of sites waiting for a change`

### Task 2: Wake a waiting site on plan save or new job

**Files:**
- Create: `packages/bootstrap/src/site-change.ts`
- Test: `packages/bootstrap/src/site-change.test.ts`
- Modify: `packages/bootstrap/src/site-plans.ts` (`saveSitePlan`, after the audit; `copySitePlan` goes through it)
- Modify: `packages/bootstrap/src/site-jobs.ts` (`addSiteJob`, after the job is stored)
- Modify: `packages/bootstrap/src/index.ts` (a dedicated listen client, same pattern as `projectionListenClient` at `index.ts:1704-1715`, ended in `close()`)
- Test: `packages/bootstrap/src/site-plans.test.ts`, `packages/bootstrap/src/site-jobs.test.ts`

**Interfaces:**
- Consumes: `SiteSignal` (Task 1).
- Produces:
  - `export const SITE_CHANGE_CHANNEL = 'central_site_changes'`
  - `export async function announceSiteChange(ctx: Pick<AppContext, 'siteSignal' | 'internalDb' | 'logger'>, siteId: string): Promise<void>` calls `ctx.siteSignal.notify(siteId)`, then `select pg_notify('central_site_changes', $siteId)`. A failed `pg_notify` logs at debug and is swallowed, like `packages/db/src/fhir-store.ts:630`. pg-mem has no `pg_notify`.
  - `export function listenForSiteChanges(client: { query(sql: string): Promise<unknown>; on(e: 'notification', cb: (m: { channel: string; payload?: string }) => void): void }, signal: SiteSignal, logger: Logger): void` runs `listen central_site_changes` and calls `signal.notify(payload)` only for that channel and a non-empty payload.

Use the internal db handle name `AppContext` already has. Check it before writing.

- [ ] **Step 1: Write the failing tests**
  - `site-change.test.ts`: `announceSiteChange wakes a local waiter even when pg_notify fails` (pg-mem db). `listenForSiteChanges notifies for its channel only` (fake client: a `fhir_changes` message does nothing, a `central_site_changes` message with payload `lab-a` wakes `lab-a`, an empty payload does nothing).
  - `site-plans.test.ts`: `saveSitePlan wakes the site's waiting call`. Start `ctx.siteSignal.wait('lab-a', 50_000)`, save a plan, and expect `true`.
  - `site-jobs.test.ts`: `addSiteJob wakes the site's waiting call`. Same shape. Also `a refused job wakes nothing`: `TooManyJobsError` leaves the wait pending.
- [ ] **Step 2:** Run the three files. The new tests fail.
- [ ] **Step 3:** Implement `site-change.ts`, call `announceSiteChange` in `saveSitePlan` and `addSiteJob`, and wire the listen client in `index.ts`. A failed connect logs a warning and leaves sites on their timer.
- [ ] **Step 4:** The three files pass. `pnpm --filter @openldr/bootstrap typecheck` exits 0.
- [ ] **Step 5: Commit** `feat(central): a plan save or new job wakes the site's waiting call`

### Task 3: Hold the plan call open

**Files:**
- Modify: `apps/server/src/sync-routes.ts:236-244` (`/api/sync/plan`)
- Modify: `apps/server/src/app.ts:263` (pass the hold option through, default `LIVE_LINK_HOLD_MS`)
- Test: `apps/server/src/sync-routes.test.ts` (or the file that already tests `/api/sync/plan`; find it first)

**Interfaces:**
- Consumes: `servePlan` (`packages/bootstrap/src/site-plans.ts:72`), `ctx.siteSignal` (Task 1), `LIVE_LINK_HOLD_MS`.
- Produces, on the wire. Request body `{ haveRevision: number, wait?: true }`. With `wait: true` the answer is `servePlan`'s answer plus `live: true`, and `woke: true` when a change ended the hold. Without `wait` the answer is byte-for-byte today's.
- `registerSyncRoutes(app, ctx, opts?: { liveHoldMs?: number })`.

Order inside the route: `sitePrincipal`, then `servePlan`. A newer plan answers at once. Otherwise `await ctx.siteSignal.wait(siteId, holdMs, abort)`, then `servePlan` again. The abort fires on `req.raw` `'close'`, so a site that hangs up frees its place. Hold no database connection or transaction across the wait. Keep `return reply...send` (the lint rule).

- [ ] **Step 1: Write the failing tests** (`app.inject`, `liveHoldMs: 200` so nothing sleeps long)
  - `plan without wait answers as before` : body has no `live`.
  - `wait answers at once when central has a newer plan` : `revision` and `plan` present, `live: true`.
  - `wait is held and woken by a plan save` : start the inject, call `saveSitePlan` for that site, answer has `plan`, `live: true`, `woke: true`.
  - `wait is woken by a new job` : `addSiteJob`, answer `unchanged: true`, `live: true`, `woke: true`.
  - `wait ends with no change after the hold` : answer `unchanged: true`, `live: true`, no `woke`.
  - `wait for one site is not woken by another site's plan`.
  - `a revoked site's token is refused before any wait` : 401 or 403, `siteSignal.waiting()` is 0.
- [ ] **Step 2:** Run the file. The new tests fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** The file passes. `pnpm --filter @openldr/server lint` and `typecheck` exit 0.
- [ ] **Step 5: Commit** `feat(central): hold a site's plan call until something changes`

### Task 4: The site's live loop

**Files:**
- Create: `packages/bootstrap/src/live-link.ts`
- Test: `packages/bootstrap/src/live-link.test.ts`

**Interfaces:**
- Produces:
  - `export const LIVE_LINK_MIN_GAP_MS = 5_000`, `LIVE_LINK_BACKOFF_MS = 30_000`, `LIVE_LINK_BACKOFF_MAX_MS = 300_000`
  - `export interface LiveLinkDeps { call(haveRevision: number, token: string, abort: AbortSignal): Promise<unknown>; getToken(): Promise<string>; haveRevision(): Promise<number>; onWake(): void; sleep(ms: number, abort: AbortSignal): Promise<void>; logger: Logger }`
  - `export function createLiveLink(deps: LiveLinkDeps): RuntimeWorker` (`RuntimeWorker` from `packages/bootstrap/src/sync-runtime.ts:13`)

Loop: get the token and revision, then `call`. Read the answer:
- no `live: true`: older central. Log once at info and end the loop.
- `plan` present or `woke: true`: call `onWake()`.
- anything else: nothing.

Then sleep `LIVE_LINK_MIN_GAP_MS` and go again. A thrown call or token error sleeps the backoff, which doubles up to the cap, and a good answer resets it. `stop()` aborts the in-flight call and the sleep. `trigger()` does nothing, because the plan worker owns triggering. `start()` twice runs one loop.

- [ ] **Step 1: Write the failing tests** (fake deps; `sleep` records its ms and resolves at once)
  - `wakes the plan worker when central sends a plan`
  - `wakes the plan worker on woke`
  - `does not wake on a plain no-change answer`, and the next call follows a `5_000` sleep.
  - `stops for an older central` : answer `{ unchanged: true }` with no `live`. One call, then `isRunning()` false, one info log.
  - `backs off 30 s, 60 s, then caps at 300 s, and resets after a good answer`
  - `stop aborts the in-flight call` : the `abort` signal passed to `call` is aborted, and no further call is made.
- [ ] **Step 2:** Run the file. It fails.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** The file passes.
- [ ] **Step 5: Commit** `feat(site): a live loop that wakes the plan cycle when central has a change`

### Task 5: The setting, the wiring and the CLI

**Files:**
- Modify: `packages/config/src/sync.ts` (`SyncConfigInputSchema` gets `liveLink: z.boolean().default(false)`; `SyncConfigView` gets `liveLink: boolean`)
- Modify: `packages/sync/src/config.ts:104-114` (`readSyncConfig` reads `sync.live_link`; `SyncConfig.liveLink: boolean`)
- Modify: `packages/bootstrap/src/sync-settings.ts` (key `liveLink: 'sync.live_link'`, read and written like `enabled`)
- Modify: `packages/bootstrap/src/index.ts:2060-2110` (`buildPlan`)
- Modify: `packages/cli/src/settings.ts:77-118` (`SYNC_FIELDS`, `coerceSyncField`, `viewToInput`, the show lines)
- Test: `packages/config/src/sync.test.ts`, `packages/sync/src/config.test.ts`, `packages/bootstrap/src/sync-settings.test.ts`, `packages/cli/src/settings.test.ts`

**Interfaces:**
- Consumes: `createLiveLink` (Task 4), `postSync` and the plan `worker` inside `buildPlan`.
- Produces: `SyncConfigView.liveLink`, `SyncConfig.liveLink`, CLI `openldr settings sync set liveLink true|false`.

In `buildPlan`, when `syncCfg.liveLink` is on, build `createLiveLink` with `call` posting `{ haveRevision, wait: true }` to `/api/sync/plan` with the abort signal, and `onWake: () => worker.trigger()`. Return one worker whose `start`, `stop` and `isRunning` cover both. Studio's save already calls `syncRuntime.reconcile()` (`apps/server/src/settings-routes.ts:134`), so the toggle takes effect at once. A CLI `settings sync set` runs in its own process and does not reconcile the server. That is the same today for the interval. Say so in the docs and do not change it here.

- [ ] **Step 1: Write the failing tests**
  - config: `liveLink defaults to false`, `liveLink true parses`.
  - `readSyncConfig`: `sync.live_link = 'true'` gives `liveLink: true`; absent or garbage gives `false`.
  - `sync-settings`: set then get round-trips `liveLink`. `a save without liveLink keeps it false` (the default).
  - CLI: `set liveLink true` stores `true`; `show` prints `liveLink = true`; `set intervalMinutes 30` keeps `liveLink` as it was (through `viewToInput`).
- [ ] **Step 2:** Run the four files. The new tests fail.
- [ ] **Step 3:** Implement, then the `buildPlan` wiring.
- [ ] **Step 4:** The four files pass. `pnpm turbo run typecheck --force --concurrency=2` exits 0.
- [ ] **Step 5: Commit** `feat(site): a setting to keep a live link to central`

### Task 6: Studio switch and docs

**Files:**
- Modify: `apps/studio/src/pages/settings/DistributedSync.tsx` (a `Switch` row after the interval row at about line 405, the same layout as the Enable sync row at lines 317-326; `liveLink` sent in `saveSync` at line 154)
- Modify: the en, fr and pt studio locale files holding `settings.general.sync.*` (find them with grep)
- Modify: `apps/studio/src/docs/0.1.8/{en,fr,pt}/sync.md` (one new step after "### 3. Set the interval")
- Modify: `apps/studio/src/docs/0.1.8/{en,fr,pt}/central-changes.md` (one line: with the live link, changes show within seconds)
- Modify: `apps/web/src/docs/0.1.8/{en,fr,pt}/lab-setups.md` (a short "Live link" note under "Bigger lab with many PCs")
- Test: `apps/studio/src/pages/settings/DistributedSync.test.tsx`

Copy (en): label **Keep a live link to central**. Description: **Changes from central arrive within seconds. Uses one open connection to central. Off: changes arrive at the next sync.**

- [ ] **Step 1: Write the failing test** `the live link switch is saved`: toggle it, save, and expect the saved input to have `liveLink: true`.
- [ ] **Step 2:** It fails.
- [ ] **Step 3:** Implement the row and the three locales. Write the docs to `HOW-TO-TEMPLATE.md`. Run `unslop` over the copy and docs.
- [ ] **Step 4:** The test passes. The docs tests pass (`pnpm --filter @openldr/studio exec vitest run src/docs`, and the web docs tests).
- [ ] **Step 5:** At 375x812 the row wraps with no sideways scroll. Take a screenshot.
- [ ] **Step 6: Commit** `feat(studio): keep a live link to central` and `docs: the live link to central`

### Task 7: Gate and live check

- [ ] **Step 1:** `pnpm turbo run test --force --concurrency=2 --continue` and `pnpm turbo run typecheck --force --concurrency=2`. Both exit 0. Grep for `out of memory` and `Test timed out` before reading a failure as a regression.
- [ ] **Step 2: Ask the operator first.** Live check with a scratch central and a scratch site from this branch, on their own ports (the slice 3 way: 3300 and 3301). This is branch code, so the dev stack on 3000 cannot run it. Set `OPENLDR_URL` on every CLI call. Measure:
  - Studio plan save at central, to the plan showing on the site's Central changes page, with the live link on. Expect under 5 s.
  - The same with the plan saved by `openldr sync plan` from a terminal (the `NOTIFY` path).
  - A job added at central shows within 5 s.
  - Stop central for a minute: the site logs a backoff and recovers when central is back.
  - Turn the live link off: no more held calls in central's log.
- [ ] **Step 3:** Tear down. Stop the scratch servers by the PID on their port, never `pkill -f`.

## Not in this slice

- Central showing which sites hold a live link right now. No user action is blocked without it. Add it if IT asks.
- Setting the live link from central's plan. The spec says the site turns it on.
- Making a CLI settings change restart the server's workers. That is the same gap the interval has today.
