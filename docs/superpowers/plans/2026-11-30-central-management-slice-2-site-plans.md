# Central management slice 2: a plan per site. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** IT at central keeps a plan for each site: which plugins and content packs it runs, at
which versions, and two settings. The site fetches the plan on its sync timer, shows its
administrator what would change, and makes itself match only after that administrator approves.
The site tells central what happened.

**Architecture:** Central stores one plan per site with a revision that goes up on every save. Two
new machine routes sit beside the slice 1 report route, scoped by `sitePrincipal`. The site asks for
a newer revision, and later sends the outcome. A site keeps the plan it last received. It works out
the difference against what it has whenever someone looks, and applies it in a fixed order on
approval. Installs go through one bootstrap function, which the marketplace route, the CLI and the
plan all share. Studio gets a Plan tab in central's site sheet and a Central changes page at the
site.

**Tech Stack:** TypeScript, Fastify, Kysely (Postgres, pg-mem in tests), Vitest, React with
shadcn/ui, react-i18next.

**Spec:** `docs/superpowers/specs/2026-11-30-central-management-design.md`, sections "How the link
works", "Approval at the site" and "Slice 2: plan per site". Slice 1 code this builds on:
`packages/sync/src/site-report.ts`, `packages/bootstrap/src/site-health.ts`,
`packages/bootstrap/src/site-report-sender.ts`, `apps/server/src/sync-routes.ts`.

## Calls this plan makes (check them)

1. **No OpenLDR version in the slice 2 plan.** The design lists it, but nothing can apply it until
   slice 4 (self-update). A field nobody can act on would show a change the admin cannot approve.
   Slice 4 adds it.
2. **No removal.** "Not in the plan" means "central has no view" (design). Slice 2 has no explicit
   remove either. A plugin or pack the site has but the plan does not name is left alone.
3. **A version change in either direction is a step.** A plan naming an older version than the
   site has shows "Change lab-bench 0.6.8 to 0.6.7". The plugin store decides whether that works,
   and a refusal is reported like any failed step.
4. **One approval applies the whole difference** for one revision. A newer revision replaces a
   waiting one. A declined or failed revision stays declined or failed until a newer one arrives,
   or until the admin approves the failed one again.
5. **`central.approve`** is a new capability. Only the Administrator preset holds it. A user limited
   to some facilities loses it, because an install changes the whole site.
6. **The notice for site admins** is a notification built from current state, the way
   `updateStateToNotification` builds the update notice. It is shown only to holders of
   `central.approve`, and only while a revision waits.
7. **The plan worker runs only in the long-running server**, the same as the report worker
   (`siteReportBuilderFor`).
8. **The result route is `POST /api/sync/plan-result`**, not the design's `job-result`. Jobs come
   in slice 3, which can name its own route. Keeping them apart keeps each body simple.

## Global Constraints

- Sites always call out. Central never calls a site. Nothing central sends takes effect before a
  site administrator approves it at the site.
- Apply order: plugins, then content packs, then settings. Stop at the first failed step. Report
  which step failed and why.
- Plugins and packs come from the site's own enabled registries (`findBundle`,
  `packages/bootstrap/src/marketplace-registries.ts:48-78`). Central sends ids and versions, never
  files.
- Settings a plan may set: `syncIntervalMinutes` (1 to 1440) and `updateCheckEnabled`. No other key.
- A plan holds at most 100 plugins and 100 packs. Ids and versions follow the slice 1 limits (200
  characters).
- Slice 1 rules still hold: no product-specific code in core, Studio rules from AGENTS.md section 5,
  every string in en, fr and pt, `h-dvh` never `h-screen`.
- Migration numbers are strict. Before Task 3, check every branch for `148_` and take the next free
  number.
- Commits: no `Co-Authored-By` trailers. One commit per task on a branch cut from main. No merge or
  push without the operator.
- Test gate: `pnpm turbo run test --force --concurrency=2 --continue` and
  `pnpm turbo run typecheck --force --concurrency=2`. Never pipe turbo through `tail`.
- Live checks: set `OPENLDR_URL` for every branch CLI call. Stop scratch servers by the PID on
  their port, never with `pkill -f`. Never touch ports 3000, 3100, 3443, 5173 or 5433.

## Review Focus

1. **A plan arrives while an apply runs.** The apply finishes against the revision it started
   with. The new revision waits afterwards. Test in Task 6.
2. **The registry cannot be reached, or does not have the version.** The difference still lists the
   step, marked "not found in this site's registries". Approval fails at that step with the
   registry's message, and central sees it. Tests in Tasks 5 and 6.
3. **The admin approves a revision that is no longer the latest** (a stale page). The route refuses
   with 409 and nothing is applied. Test in Task 7.
4. **A site's result reaches central late, or twice.** Central keeps the result for the revision it
   names. An older revision's result never overwrites a newer one. Test in Task 4.
5. **A plugin needs a newer CE than the site runs.** The difference names the CE it needs. Approval
   fails at that step with the plugin store's compatibility message (`runtime.ts:219-223`). Tests
   in Tasks 5 and 6.

---

### Task 1: The plan's shape and its parser

**Files:**
- Create: `packages/sync/src/site-plan.ts`, `packages/sync/src/site-plan.test.ts`
- Create: `packages/sync/src/iso-time.ts` (slice 1's private ISO date reader, moved so both files share it)
- Modify: `packages/sync/src/site-report.ts` (import the moved reader), `packages/sync/src/index.ts`

**Interfaces:**
- Produces:

```ts
export interface PlanBundle { id: string; version: string }
export interface SitePlan {
  plugins: PlanBundle[];  // max 100, ids unique
  packs: PlanBundle[];    // max 100, ids unique
  settings: { syncIntervalMinutes?: number; updateCheckEnabled?: boolean };
}
export const SITE_PLAN_MAX_BUNDLES = 100;
export function parseSitePlan(raw: unknown): SitePlan | null;
// What a site sends back about one revision.
export type PlanOutcome = 'applied' | 'declined' | 'failed';
export interface PlanStepResult { kind: 'plugin' | 'pack' | 'setting'; id: string; to: string; ok: boolean; error: string | null }
export interface PlanResult { revision: number; outcome: PlanOutcome; by: string; at: string; steps: PlanStepResult[] }
export function parsePlanResult(raw: unknown): PlanResult | null;
```

- [ ] **Step 1: Write the failing tests**: a full plan parses and equals its input; unknown keys drop;
  a duplicate plugin id, 101 packs, an id over 200 characters, an id that is not
  `/^[a-z0-9][a-z0-9._-]*$/`, a `syncIntervalMinutes` of 0 or 1441, and an unknown setting key each
  give `null`; an empty plan parses. A result parses; an unknown outcome, a negative or fractional
  revision, an `at` that is not ISO 8601 with a zone, and an error over 2000 characters each give
  `null`.
- [ ] **Step 2: Run** `pnpm --filter @openldr/sync exec vitest run src/site-plan.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** in the style of `site-report.ts`, using the moved date reader. Keep
  `site-report.test.ts` passing unchanged.
- [ ] **Step 4: Run** the new test and `src/site-report.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sync): the site plan and its result`.

### Task 2: One install function for the route, the CLI and the plan

**Files:**
- Create: `packages/bootstrap/src/marketplace-install.ts`, `packages/bootstrap/src/marketplace-install.test.ts`
- Modify: `packages/bootstrap/src/index.ts` (export)
- Modify: `apps/server/src/marketplace-routes.ts:228-265` (the install route calls it)
- Modify: `packages/cli/src/market.ts:97-235` (`installBundle`, `installForm`, `installPack` call it)

**Interfaces:**
- Consumes: `ctx.plugins.install`, `ctx.marketplaceForms.install`, `ctx.marketplacePacks.install`.
- Produces:

```ts
export interface InstallActor { id: string | null; name: string }
export interface InstallBundleOptions {
  actor: InstallActor;
  /** What the installer may grant a content pack: their capabilities, or 'all' for the local operator. */
  installerCapabilities: string[] | 'all';
  /** For a plugin or form: who approved, and the capabilities they acknowledged. */
  approval?: { approvedBy: string; acknowledgedCapabilities: string[] };
  auditActor?: AuditActor;
  sourceRef?: string;
}
export type InstallBundleResult =
  | { kind: 'plugin' | 'form-template'; id: string; version: string }
  | ({ kind: 'content-pack' } & ContentPackInstallResult);
export async function installMarketplaceBundle(ctx: AppContext, bundle: Bundle, opts: InstallBundleOptions): Promise<InstallBundleResult>;
```

This task changes no behaviour. The route keeps its responses and status codes, and the CLI keeps
its messages, dry runs and the `--force` and update checks. Those checks stay in the CLI, because
they are CLI choices. Only the install call moves.

- [ ] **Step 1: Write the failing tests** for `installMarketplaceBundle` with fake ctx stores: a
  plugin bundle calls `plugins.install` with the wasm, the public key, the ui and the approval; a
  form calls `marketplaceForms.install`; a pack calls `marketplacePacks.install` with
  `{ ...actor, capabilities: installerCapabilities }`; a pack's failed result comes back as it is.
- [ ] **Step 2: Run** them. Expected: FAIL (module not found).
- [ ] **Step 3: Implement**, then point the route and the CLI at it.
- [ ] **Step 4: Run** the new tests, `apps/server` `src/marketplace-routes.test.ts`, and
  `packages/cli` `src/market.test.ts`. Expected: PASS with no change to the existing assertions.
- [ ] **Step 5: Commit** `refactor(marketplace): one install function for the route, the CLI and site plans`.

### Task 3: Tables and stores

**Files:**
- Create: `packages/db/src/migrations/internal/148_site_plans.ts` (number per Global Constraints)
- Modify: `packages/db/src/migrations/internal/index.ts`, `packages/db/src/migrations/migrations.test.ts`
  (the pinned list), `packages/db/src/schema/internal.ts`
- Create: `packages/db/src/site-plan-store.ts`, `packages/db/src/site-plan-store.test.ts`
- Create: `packages/db/src/received-plan-store.ts`, `packages/db/src/received-plan-store.test.ts`
- Modify: `packages/db/src/index.ts`, `packages/bootstrap/src/index.ts` (create both stores and
  add `sitePlans` and `receivedPlan` to `AppContext`), `apps/server/src/test-helpers.ts` (stubs)

**Interfaces:**
- Produces:

```ts
// Central. site_plans: site_id text pk, revision integer not null, plan jsonb not null,
//   saved_at timestamptz not null default now(), saved_by text.
// site_plan_results: site_id text pk, revision integer not null, result jsonb not null,
//   received_at timestamptz not null default now().
export interface SitePlanRow { siteId: string; revision: number; plan: unknown; savedAt: Date; savedBy: string | null }
export interface SitePlanStore {
  get(siteId: string): Promise<SitePlanRow | undefined>;
  /** Saves and returns the new revision: 1 for a first plan, else the stored one plus 1. One transaction. */
  save(siteId: string, plan: unknown, savedBy: string | null): Promise<number>;
  getResult(siteId: string): Promise<{ revision: number; result: unknown; receivedAt: Date } | undefined>;
  /** Keeps the result only when its revision is at least the stored one. Returns whether it was kept. */
  putResult(siteId: string, revision: number, result: unknown): Promise<boolean>;
}
// Site. received_plan: one row, id text pk = 'current', revision integer, plan jsonb,
//   received_at timestamptz, state text ('waiting'|'applying'|'applied'|'declined'|'failed'),
//   result jsonb null, result_sent boolean not null default false.
export type ReceivedPlanState = 'waiting' | 'applying' | 'applied' | 'declined' | 'failed';
export interface ReceivedPlanRow { revision: number; plan: unknown; receivedAt: Date; state: ReceivedPlanState; result: unknown | null; resultSent: boolean }
export interface ReceivedPlanStore {
  get(): Promise<ReceivedPlanRow | undefined>;
  /** Stores a newer revision as waiting, unless an apply is running. Returns false when it did not store it. */
  receive(revision: number, plan: unknown): Promise<boolean>;
  /** waiting or failed to applying, for this revision only. False when another state or revision. */
  startApply(revision: number): Promise<boolean>;
  finish(revision: number, state: 'applied' | 'declined' | 'failed', result: unknown): Promise<void>;
  markResultSent(revision: number): Promise<void>;
}
```

- [ ] **Step 1: Write the failing tests**: central save gives revisions 1 then 2; `putResult` with an
  older revision is refused and keeps the newer one (Review Focus 4); the same revision twice
  overwrites. Site `receive` of a newer revision while `applying` returns false (Review Focus 1);
  `receive` of the same or an older revision returns false; `startApply` of a revision that is not
  the current one returns false; `startApply` from `failed` works (approve again); `finish` sets
  `result_sent` false.
- [ ] **Step 2: Run** `pnpm --filter @openldr/db exec vitest run src/site-plan-store.test.ts src/received-plan-store.test.ts src/migrations`. Expected: FAIL.
- [ ] **Step 3: Implement** the migration (public schema, `down` drops all three tables) and the
  stores. `save` reads and writes inside one transaction (`db.transaction()`). `receive` and
  `startApply` are single conditional `update ... where` statements, so two callers cannot both win.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): site plans at central and the received plan at a site`.

### Task 4: Central: save plans, serve them, take results

**Files:**
- Create: `packages/bootstrap/src/site-plans.ts`, `packages/bootstrap/src/site-plans.test.ts`
- Modify: `packages/bootstrap/src/index.ts` (export)
- Modify: `apps/server/src/sync-routes.ts` (two machine routes), `apps/server/src/sync-routes.test.ts`
- Modify: `apps/server/src/settings-routes.ts` (three routes), `apps/server/src/settings-sync-routes.test.ts`

**Interfaces:**
- Consumes: `parseSitePlan`, `parsePlanResult` (Task 1); `ctx.sitePlans` (Task 3); `ctx.syncSites`.
- Produces:

```ts
export interface SitePlanView { siteId: string; revision: number | null; plan: SitePlan | null; savedAt: string | null; savedBy: string | null; result: PlanResult | null }
export async function getSitePlan(ctx: AppContext, siteId: string): Promise<SitePlanView>;           // throws SiteNotFoundError
export async function saveSitePlan(ctx: AppContext, siteId: string, plan: unknown, actor: AuditActor): Promise<SitePlanView>; // InvalidPlanError, SiteNotFoundError; audits central.plan.save
export async function copySitePlan(ctx: AppContext, fromSiteId: string, toSiteId: string, actor: AuditActor): Promise<SitePlanView>; // NoPlanError when the source has none
export async function servePlan(ctx: AppContext, siteId: string, haveRevision: number): Promise<{ revision: number; plan: SitePlan } | { revision: number | null; unchanged: true }>;
export async function takePlanResult(ctx: AppContext, siteId: string, raw: unknown): Promise<'kept' | 'stale' | 'invalid'>; // audits central.plan.result when kept
```

Routes:
- `POST /api/sync/plan` (machine, `sitePrincipal`): body `{ haveRevision: number }` (non-finite reads
  as 0). Answers `servePlan` for the token's site.
- `POST /api/sync/plan-result` (machine): body a `PlanResult`. 204 when kept or stale, 400 when invalid.
- `GET /api/settings/sync/sites/:siteId/plan` (central.manage): `SitePlanView`, 404 for an unknown site.
- `PUT /api/settings/sync/sites/:siteId/plan` (central.manage): body a `SitePlan`; 200 `SitePlanView`, 400 `{ error }`.
- `POST /api/settings/sync/sites/:siteId/plan/copy-from/:fromSiteId` (central.manage): 200, 404 when
  either site is unknown or the source has no plan.

- [ ] **Step 1: Write the failing tests**: `saveSitePlan` refuses an invalid plan and a revoked or
  unknown site, and audits with the plan in metadata; `copySitePlan` gives the target a new revision
  with the source's content; `servePlan` returns `unchanged` when `haveRevision` equals the stored
  one, and the plan when it is lower; `takePlanResult` returns `stale` for an older revision. Route
  tests: both machine routes refuse no token (401) and a revoked site (403), and use the token's
  site id; the three settings routes give 403 without `central.manage`, 200 with it, and 404 for an
  unknown site.
- [ ] **Step 2: Run** `pnpm --filter @openldr/bootstrap exec vitest run src/site-plans.test.ts` and
  `pnpm --filter @openldr/server exec vitest run src/sync-routes.test.ts src/settings-sync-routes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Keep the server's return/await `reply.send` rule.
- [ ] **Step 4: Run** the same commands and `pnpm --filter @openldr/server lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(central): save a plan per site and serve it to the site`.

### Task 5: Site: what the plan would change

**Files:**
- Create: `packages/bootstrap/src/plan-difference.ts`, `packages/bootstrap/src/plan-difference.test.ts`
- Modify: `packages/rbac/src/catalog.ts`, `packages/rbac/src/data-scope.ts` and their tests,
  `packages/db/src/role-store.test.ts` (`central.approve`, as slice 1 Task 4 did for `central.manage`),
  `apps/studio/src/i18n/{en,fr,pt}.ts` (`roles.capability.central.approve`)

**Interfaces:**
- Consumes: `SitePlan` (Task 1); `ctx.plugins.list()`, `ctx.marketplacePacks.list()`,
  `getSyncConfig`, `ctx.updateCheck.read`, `findBundle` with `CE_VERSION`.
- Produces:

```ts
// catalog: { key: 'central.approve', group: 'central', label: 'Approve changes from central',
//   description: 'See and approve or decline the changes central plans for this site.' }
export type PlanStep =
  | { kind: 'plugin' | 'pack'; id: string; from: string | null; to: string;
      capabilities: string[];        // a plugin's capabilities, acknowledged on approval; [] for a pack
      problem: string | null }       // e.g. "not found in this site's registries", "needs CE >=0.1.16"
  | { kind: 'setting'; id: 'syncIntervalMinutes' | 'updateCheckEnabled'; from: string; to: string; problem: null };
export async function planDifference(ctx: AppContext, plan: SitePlan): Promise<PlanStep[]>;
```

Rules: a plugin step when no active version runs or the active version differs; a pack step when it
is not installed, its version differs, or its last install failed; a setting step when the value
differs. Steps come out in apply order: plugins, then packs, then settings, each in plan order. A
registry error never throws: it becomes that step's `problem`.

- [ ] **Step 1: Write the failing tests** with fake stores and a fake `findBundle`: nothing installed
  gives one install step per plan entry; the same version gives no step; a different version gives
  a `from`/`to` step; a plugin or pack the site has but the plan omits gives no step (call 2); a
  failed pack gives a step; `findBundle` throwing gives that step's `problem` and the other steps
  still appear (Review Focus 2); the CE refusal message becomes the `problem` (Review Focus 5); the
  sync interval and update check give steps only when different. Catalog tests: `central.approve`
  exists, only the Administrator preset holds it, a facility-limited user loses it.
- [ ] **Step 2: Run** `pnpm --filter @openldr/bootstrap exec vitest run src/plan-difference.test.ts`,
  `pnpm --filter @openldr/rbac test`, `pnpm --filter @openldr/db exec vitest run src/role-store.test.ts`,
  `pnpm --filter @openldr/studio exec vitest run src/i18n`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same commands. Expected: PASS.
- [ ] **Step 5: Commit** `feat(central): what a site plan would change, and who may approve it`.

### Task 6: Site: fetch, apply, decline and report

**Files:**
- Create: `packages/bootstrap/src/site-plan-runner.ts`, `packages/bootstrap/src/site-plan-runner.test.ts`
- Create: `packages/bootstrap/src/apply-site-plan.ts`, `packages/bootstrap/src/apply-site-plan.test.ts`
- Modify: `packages/bootstrap/src/sync-runtime.ts` (optional `buildPlan`, started like `buildReport`),
  `packages/bootstrap/src/sync-runtime.test.ts`, `packages/bootstrap/src/index.ts` (wiring, server only)

**Interfaces:**
- Consumes: `planDifference` (Task 5), `installMarketplaceBundle` (Task 2), `findBundle`,
  `ctx.receivedPlan` (Task 3), `getSyncConfig` and `setSyncConfig`, `ctx.syncRuntime.reconcile()`,
  `ctx.updateCheck.setEnabled`, `recordAuditEvent`.
- Produces:

```ts
export function createSitePlanRunner(deps: {
  fetchPlan: (haveRevision: number, token: string) => Promise<{ revision: number; plan: unknown } | { unchanged: true }>;
  sendResult: (result: PlanResult, token: string) => Promise<void>;
  getToken: () => Promise<string>;
  store: ReceivedPlanStore;
  onNewPlan: (revision: number) => Promise<void>; // audits central.plan.received
  logger: Logger;
}): { runCycle(): Promise<CycleResult> };
export async function applySitePlan(ctx: AppContext, revision: number, approver: { id: string | null; name: string; capabilities: string[] | 'all' }): Promise<PlanResult>;
export async function declineSitePlan(ctx: AppContext, revision: number, approver: { id: string | null; name: string }): Promise<PlanResult>;
export class StalePlanError extends Error {} // the revision is not the current waiting or failed one
```

A cycle sends an unsent result first, then asks for a newer plan. A plan that does not parse is
logged and ignored. A 404 from an older central is logged once at debug, as for the report. The
cycle always returns `drained`.

`applySitePlan`: `startApply(revision)` or throw `StalePlanError`; work out the difference again;
run the steps in order with `installMarketplaceBundle`, using the approver's capabilities and
acknowledging each plugin's capabilities; set the sync interval through `setSyncConfig` (secrets
left out, so the stored ones stay), then `reconcile()`; set the update check with `setEnabled`. Stop
at the first failure. Store the result as `applied` or `failed`. Audit `central.plan.apply` with
the result. Steps with a `problem` are attempted too, so the real error is the one reported.

- [ ] **Step 1: Write the failing tests**: the runner stores a newer plan as waiting and audits once;
  stores nothing when unchanged; sends an unsent result and marks it sent; keeps it unsent when the
  send fails; ignores a plan that does not parse; returns `drained` on every path. Apply: steps run
  in order; the second of three failing stops the third and the result names it; the CE refusal
  comes through as that step's error (Review Focus 5); a missing registry version fails at its step
  (Review Focus 2); the sync interval step calls `reconcile`; a stale revision throws
  `StalePlanError` and changes nothing; a plan received during an apply waits until the apply is done
  (Review Focus 1, using the store's `receive` refusal). Decline stores `declined` and touches
  nothing. Runtime: the plan worker starts in every sync mode and stops on a reconcile to disabled.
- [ ] **Step 2: Run** `pnpm --filter @openldr/bootstrap exec vitest run src/site-plan-runner.test.ts src/apply-site-plan.test.ts src/sync-runtime.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `index.ts`, pass `buildPlan` only when `opts.startSyncWorkers`, as
  `siteReportBuilderFor` does for the report. Use a fetch that keeps the HTTP status, like the report.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sync): a site fetches its plan, applies it on approval and reports back`.

### Task 7: Site routes and the notice

**Files:**
- Create: `apps/server/src/central-changes-routes.ts`, `apps/server/src/central-changes-routes.test.ts`
- Modify: `apps/server/src/app.ts` (register the routes, next to `registerNotificationRoutes`)
- Modify: `packages/bootstrap/src/notifications.ts` (new type `central_changes_waiting`, built from
  state), `packages/bootstrap/src/notifications.test.ts`, `apps/server/src/notification-routes.ts`,
  `apps/server/src/notification-routes.test.ts`

**Interfaces:**
- Consumes: Tasks 5 and 6.
- Produces, all guarded by `central.approve`:
  - `GET /api/central-changes`: `{ revision, receivedAt, state, steps: PlanStep[], result: PlanResult | null } | { revision: null }`.
  - `POST /api/central-changes/:revision/approve`: 200 `PlanResult`; 409 `{ error: 'stale' }` for
    a revision that is not current (Review Focus 3); 409 `{ error: 'busy' }` while applying.
  - `POST /api/central-changes/:revision/decline`: the same codes.
  - The notification feed gains one synthesised entry, "Changes from central wait for approval",
    linking to `/settings/central-changes`. Only users with `central.approve` get it, and only while
    the state is `waiting`.

- [ ] **Step 1: Write the failing tests**: 403 without `central.approve`; GET with no plan gives
  `{ revision: null }`; approve passes `req.user.capabilities` to `applySitePlan`; a stale revision
  gives 409 and nothing runs; the notice appears for a holder while waiting and not after approval,
  and never for a user without the capability.
- [ ] **Step 2: Run** `pnpm --filter @openldr/server exec vitest run src/central-changes-routes.test.ts src/notification-routes.test.ts` and
  `pnpm --filter @openldr/bootstrap exec vitest run src/notifications.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same commands and the server lint. Expected: PASS.
- [ ] **Step 5: Commit** `feat(central): a site admin sees, approves or declines central's changes`.

### Task 8: CLI

**Files:**
- Modify: `packages/cli/src/sync.ts`, `packages/cli/src/sync.test.ts`
- Create: `packages/cli/src/central.ts`, `packages/cli/src/central.test.ts`
- Modify: `packages/cli/src/program.ts`, `packages/cli/src/command-meta.ts`, `packages/cli/src/command-meta.test.ts`

**Interfaces:**
- Consumes: Tasks 4 and 6.
- Produces:
  - At central (`central.manage`): `openldr sync plan show <siteId> [--json]`;
    `openldr sync plan set <siteId> [--plugin id@version]... [--pack id@version]... [--sync-interval <minutes>] [--update-check on|off] [--json]`,
    which replaces the whole plan; `openldr sync plan copy <fromSiteId> <toSiteId> [--json]`.
  - At a site (`central.approve`): `openldr central changes [--json]` prints the steps;
    `openldr central approve <revision> [--json]` and `openldr central decline <revision> [--json]`.
    Neither takes `--force`: the revision number is the confirmation.
- Plain text escapes site and plan text as slice 1's `safe()` does.

- [ ] **Step 1: Write the failing tests**: `plan set` builds the plan from repeated flags and refuses a
  bad `id@version` with exit 1; `plan show` prints the revision, the plan and the last result;
  `central changes` prints one line per step with its `problem`; `approve` with a stale revision
  exits 1 with "this revision is no longer the current one"; command-meta lists the new commands
  with their capabilities and arguments.
- [ ] **Step 2: Run** `pnpm --filter @openldr/cli exec vitest run src/sync.test.ts src/central.test.ts src/command-meta.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command and then the whole CLI package. Expected: PASS.
- [ ] **Step 5: Commit** `feat(cli): site plans at central and central changes at a site`.

### Task 9: Studio at central: the Plan tab

**Files:**
- Modify: `apps/studio/src/api.ts` (plan types and the three settings calls)
- Modify: `apps/studio/src/pages/settings/SiteReportSheet.tsx` (tabs: Report, Plan) and its test
- Create: `apps/studio/src/pages/settings/SitePlanTab.tsx`, `SitePlanTab.test.tsx`
- Modify: `apps/studio/src/i18n/{en,fr,pt}.ts`

Behaviour:
- The Plan tab shows the revision, who saved it and when, and the last result from the site
  (Applied, Declined, Failed at step N with the error, or Waiting for the site). Then three lists:
  Plugins, Content packs, Settings. Each is a paginated table.
- The tab's `⋯` menu (in the row under the header, as in `LinkMatchingSheet.tsx`) holds Add plugin,
  Add content pack, Copy plan from another site, and Save plan. Each row's `⋯` holds Change version
  and Remove from plan. Add and Change open a small sheet with id and version fields, label left.
- Save sends the whole plan. Success shows a toast with the new revision. A 400 shows the server's
  message in a toast.
- Without `central.manage` the tab is not shown.

- [ ] **Step 1: Write the failing tests**: the tab lists the plan; add, change and remove edit the
  draft; Save sends the edited plan and toasts the revision; Copy calls the copy route and reloads;
  the last result shows each state; every table paginates.
- [ ] **Step 2: Run** `pnpm --filter @openldr/studio exec vitest run src/pages/settings/SitePlanTab.test.tsx src/pages/settings/SiteReportSheet.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement**, copying the sheet shell from `forms-builder/FieldEditorSheet.tsx`.
- [ ] **Step 4: Run** the same command, `src/i18n`, and the Studio typecheck. Expected: PASS.
- [ ] **Step 5: Mobile check** at 375x812 on the Task 12 central. Screenshot for the operator.
- [ ] **Step 6: Commit** `feat(studio): edit a site's plan at central`.

### Task 10: Studio at the site: Central changes

**Files:**
- Create: `apps/studio/src/pages/settings/CentralChanges.tsx`, `CentralChanges.test.tsx`
- Create: `apps/studio/src/pages/settings/CentralChangesSheet.tsx`, `CentralChangesSheet.test.tsx`
- Modify: `apps/studio/src/pages/settings/settingsNav.ts`, `apps/studio/src/App.tsx` (route `central-changes`, `central.approve`)
- Modify: `apps/studio/src/api.ts`, `apps/studio/src/i18n/{en,fr,pt}.ts`

Behaviour:
- The page shows one row for the current revision: revision, received, state, number of changes.
  `StripedEmpty` with "Central has not sent changes" when there is none; `LoadingState` while
  loading. The table paginates.
- The row's `⋯` holds View changes, Approve (waiting or failed), and Decline (waiting).
- View changes opens a sheet listing each step in plain words: "Install lab-bench 0.6.7", "Update
  lab-bench 0.6.2 to 0.6.7", "Set sync interval to 30 minutes", with any `problem` under its step
  and a plugin's capabilities under it. After an apply, each step shows done or failed with the
  error.
- Approve and Decline use a confirm dialog. A confirm prompt is one of the cases AGENTS.md section
  5 allows a dialog for. The result goes in a toast. A 409 stale reloads the page with a toast
  saying a newer revision arrived.

- [ ] **Step 1: Write the failing tests**: the empty state; the row and its menu items per state;
  the sheet's wording for install, update, setting, problem and capabilities; approve calls the
  route and toasts; a 409 reloads; the nav shows Central changes only with `central.approve`.
- [ ] **Step 2: Run** `pnpm --filter @openldr/studio exec vitest run src/pages/settings/CentralChanges.test.tsx src/pages/settings/CentralChangesSheet.test.tsx src/pages/settings/SettingsShell.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command, `src/i18n`, and the Studio typecheck. Expected: PASS.
- [ ] **Step 5: Mobile check** at 375x812 on the Task 12 site. Screenshot for the operator.
- [ ] **Step 6: Commit** `feat(studio): a site admin approves central's changes`.

### Task 11: Docs in en, fr and pt

**Files:**
- Create: `apps/studio/src/docs/0.1.8/{en,fr,pt}/central-changes.md` (site admin guide, per
  `HOW-TO-TEMPLATE.md`), registered in `apps/studio/src/docs/registry.ts`
- Modify: `apps/studio/src/docs/0.1.8/{en,fr,pt}/sync.md` (a section "Set a site's plan" for IT at central)
- Modify: `apps/web/src/docs/0.1.8/{en,fr,pt}/lab-setups.md` (one line: central can plan a site's
  plugins and packs; the site's administrator approves every change)

Content: what a plan can and cannot set (no OpenLDR version yet, no removal), the apply order, that
nothing happens without approval, how to approve again after a failure, and the CLI commands.

- [ ] **Step 1: Write** the en pages, then fr and pt with the same headings.
- [ ] **Step 2: Run** `pnpm --filter @openldr/studio exec vitest run src/docs` and `pnpm --filter @openldr/web test`. Expected: PASS.
- [ ] **Step 3: Commit** `docs: site plans and central changes, in en, fr and pt`.

### Task 12: Gate and a two-install check

- [ ] **Step 1: Run the full gate** (Global Constraints). Expected: every package green. A timeout
  in a package this branch does not touch gets re-run alone and reported. The gate is not called
  passed until the full command exits 0.
- [ ] **Step 2: Ask the operator** before the live check, with the same setup as slice 1: a branch
  central on a free port with a scratch Postgres and the dev Keycloak for logins only, and a branch
  launcher as the site. Set `OPENLDR_URL` on every CLI call.
- [ ] **Step 3: Live check**: give the site a local registry folder with one test plugin at two
  versions. At central, set a plan with that plugin at the older version and a sync interval of 2.
  Expected: within one interval the site's Central changes page lists both steps, and the site
  admin gets the notice. Approve. Expected: the plugin is installed, the interval is 2, and central
  shows Applied. Change the plan to the newer version and approve. Expected: Applied. Set a version
  the registry lacks and approve. Expected: Failed at step 1, with the registry's message at central.
- [ ] **Step 4: Report** what passed, with output and screenshots, and what was not shown.
- [ ] **Step 5: After the operator merges**, run `pnpm make:changelog` and commit
  `apps/web/src/landing/changelog.json`.
