# Central management slice 3: user jobs. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** IT at central can ask a site to add a user, disable a user or reset a user's password.
Each request is a job for one site. It does nothing until a site administrator approves it at the
site. A new or reset password is made at the site, shown once to the approving admin, and shown
once to the IT user who asked.

**Architecture:** Central keeps a job list per site. The site fetches its open jobs on the same
timer as its plan, keeps them, and lists them on the Central changes page beside the plan. On
approval the site runs the job through the same ports the Users page uses, then sends the outcome
back. A temporary password travels back with the outcome, sealed at rest on both sides, and is
deleted once read or after 7 days. Studio gets a Users tab in central's site sheet. The site's
Central changes page and CLI learn jobs.

**Tech Stack:** TypeScript, Fastify, Kysely (Postgres, pg-mem in tests), Vitest, React with
shadcn/ui, react-i18next.

**Spec:** `docs/superpowers/specs/2026-11-30-central-management-design.md`, sections "How the link
works", "Approval at the site" and "Slice 3: user jobs". Slice 2 code this builds on:
`packages/sync/src/site-plan.ts`, `packages/bootstrap/src/site-plan-runner.ts`,
`packages/bootstrap/src/apply-site-plan.ts`, `apps/server/src/central-changes-routes.ts`,
`apps/studio/src/pages/settings/CentralChanges.tsx`, `SitePlanTab.tsx`.

## Calls this plan makes (check them)

1. **Two new machine routes, not a change to the plan route.** `POST /api/sync/jobs` (the site's
   open jobs) and `POST /api/sync/job-result` (one outcome). The design folds jobs into the plan
   call. Keeping them apart leaves slice 2's tested plan contract alone, and an older site simply
   never calls the new routes.
2. **One approval per job.** Jobs are separate requests from separate people, so the admin approves
   or declines each one. No "approve all".
3. **The approver must also hold the site's own user permissions:** `users.manage` for add and
   disable, `users.reset_password` for reset. `central.approve` alone is not enough to make an
   account. This follows slice 2, where an install used the approver's own capabilities.
4. **No cancel at central.** A mistaken job is declined at the site. Which user action is broken
   without cancel? None: decline covers it.
5. **A job names one role**, by slug, as the Users page assigns one role per person. The site
   refuses the job when the role does not exist there (`ctx.roles.getBySlug`). Central does not
   know a site's roles in this slice; a failed job says which role was missing.
6. **A user is found by exact username.** At the site: the users row by username
   (`users.getByUsername`), else, for Keycloak, the directory entry whose username matches exactly.
   No match fails the job with "no user named X".
7. **The temporary password is made at the site** with `generateTemporaryPassword`
   (`packages/bootstrap/src/local-accounts.ts:51`), sealed with `ctx.encryptSecret` until central
   acknowledges the result, then deleted at the site. Central seals it too and deletes it on the
   first reveal, or 7 days after it arrived. It never enters a log, the audit or a listed job.
8. **Only the IT user who asked may reveal it**, matched by user id, or, for a local CLI request
   with no id, by CLI actor name. Anyone else with `central.manage` sees "a password is waiting for
   <name>".
9. **At most 50 open jobs per site.** Central refuses the 51st with a plain message.
10. **The notice for site admins** counts waiting jobs too: "Changes from central wait for
    approval" covers a waiting plan revision or any waiting job.
11. **The jobs call the same code the Users page calls**, at the level of the ports and the shared
    bootstrap function: `ctx.auth.directory.create` (the route at `apps/server/src/users-routes.ts:182`
    calls it inline), `setAccountStatus` (`packages/bootstrap/src/account-status.ts:17`) and
    `ctx.auth.resetPassword`. The plan does not move the Users route's inline create into
    bootstrap; no user action needs that.

## Global Constraints

- Sites always call out. Central never calls a site. Nothing central sends takes effect before a
  site administrator approves it at the site.
- A job does exactly one thing to one account. Kinds: `add_user`, `disable_user`,
  `reset_password`. No other kind in this slice.
- Username: 1 to 100 characters, trimmed, no control characters. Name and email: optional, at most
  200 characters. Role: 1 to 100 characters. Job id: a UUID central makes.
- A temporary password is never written to a log, the audit, an error message or a listed job.
- Slice 1 and 2 rules still hold: no product-specific code in core, Studio rules from AGENTS.md
  section 5, every string in en, fr and pt, `h-dvh` never `h-screen`.
- Migration numbers are strict. Before Task 2, check every branch for `149_` and take the next free
  number.
- Commits: no `Co-Authored-By` trailers. One commit per task on `feat/central-user-jobs`, cut from
  main at 29ddd86df. No merge or push without the operator.
- Test gate: `pnpm turbo run test --force --concurrency=2 --continue` and
  `pnpm turbo run typecheck --force --concurrency=2`. Never pipe turbo through `tail`. Under heavy
  machine load, cap workers with `VITEST_MAX_THREADS=4 VITEST_MAX_FORKS=4`.
- Live checks: set `OPENLDR_URL` for every branch CLI call. Stop scratch servers by the PID on
  their port, never with `pkill -f`. Never touch ports 3000, 3100, 3443, 5173 or 5433. Send to
  Codex with `agent-relay tell @codex-df27548eb0a1`, never `send --room`.

## Review Focus

1. **The password is seen only by the two people meant to see it.** A second reveal at central
   gets 410. Another IT user gets 403. The site's approve answer carries it once; listing the
   site's jobs never does. Tests in Tasks 3, 5 and 6.
2. **A result is lost on the way back.** The site keeps the sealed password and re-sends the result
   each cycle until central acknowledges it. Central stores the first result for a job and answers
   "already have it" to a repeat, keeping the password it already holds. Tests in Tasks 3 and 4.
3. **Two admins approve the same job at once.** One runs it. The other gets 409. Test in Task 5.
4. **The account already exists, or the role does not.** The job fails with that reason, nothing is
   created, and central sees the reason. Test in Task 5.
5. **Keycloak sign-in.** Add, disable and reset go through `ctx.auth` and `setAccountStatus`, so a
   Docker site on Keycloak runs them too. Test with a stub directory in Task 5. The live check
   covers local sign-in only; the report says so.

---

### Task 1: The job's shape and its parsers

**Files:**
- Create: `packages/sync/src/site-job.ts`, `packages/sync/src/site-job.test.ts`
- Modify: `packages/sync/src/index.ts`

**Interfaces:**
- Produces:

```ts
export type SiteJobKind = 'add_user' | 'disable_user' | 'reset_password';
export interface SiteJob {
  id: string;                 // UUID from central
  kind: SiteJobKind;
  username: string;
  role: string | null;        // add_user only, required there
  name: string | null;        // add_user only
  email: string | null;       // add_user only
  requestedBy: string;        // central user name, for the site admin to read
  requestedAt: string;        // ISO
}
export type JobOutcome = 'done' | 'declined' | 'failed';
export interface JobResult {
  jobId: string;
  outcome: JobOutcome;
  by: string;                 // the site admin, max 200
  at: string;                 // ISO
  error: string | null;       // failed only, max 2000
  temporaryPassword: string | null; // done only
}
export const SITE_JOBS_MAX_OPEN = 50;
export function parseSiteJob(raw: unknown): SiteJob | null;
export function parseJobResult(raw: unknown): JobResult | null;
```

- [ ] **Step 1: Write the failing tests** in `site-job.test.ts`: a valid job of each kind parses;
  `add_user` without a role is refused; a role on `disable_user` is refused; a username with a
  newline, an empty one and one of 101 characters are refused; an id that is not a UUID is
  refused; a `temporaryPassword` on an outcome other than `done` is refused; an error over 2000
  characters is refused; an `error` on `done` is refused.
- [ ] **Step 2: Run** `pnpm --filter @openldr/sync exec vitest run src/site-job.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, reusing `isIsoTime` from `iso-time.ts` and the control-character rule
  of `site-plan.ts`.
- [ ] **Step 4: Run** the same command and `pnpm --filter @openldr/sync typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sync): the shape of a user job and its result`.

### Task 2: Tables and stores

**Files:**
- Create: `packages/db/src/migrations/internal/149_site_jobs.ts` (number checked first)
- Modify: `packages/db/src/schema/internal.ts`, `packages/db/src/migrations.test.ts` (pinned list)
- Create: `packages/db/src/site-job-store.ts`, `packages/db/src/received-job-store.ts` and tests
- Create: `packages/db/src/site-job-store.live.test.ts`
- Modify: `packages/db/src/index.ts`, `packages/bootstrap/src/index.ts` (AppContext `siteJobs`,
  `receivedJobs`), `apps/server/src/test-helpers.ts` (stubs)

Tables:
- `site_jobs` (central): `id uuid pk`, `site_id text`, `kind text`, `job jsonb` (the SiteJob),
  `requested_by_id text null`, `requested_by_name text`, `created_at timestamptz`, `state text`
  (`waiting`, `done`, `declined`, `failed`), `result jsonb null` (the JobResult without the
  password), `result_at timestamptz null`, `secret text null` (sealed), `secret_until timestamptz null`.
  Index on `(site_id, state)`.
- `received_jobs` (site): `id uuid pk`, `job jsonb`, `received_at timestamptz`, `state text`
  (`waiting`, `running`, `done`, `declined`, `failed`), `result jsonb null` (without the
  password), `result_at text null`, `result_sent boolean`, `secret text null` (sealed).

**Interfaces:**
- Produces:

```ts
export interface SiteJobStore {
  add(siteId: string, job: SiteJob, by: { id: string | null; name: string }): Promise<void>;
  openCount(siteId: string): Promise<number>;
  listOpen(siteId: string): Promise<SiteJob[]>;            // state waiting, oldest first
  list(siteId: string, page: { offset: number; limit: number }): Promise<{ rows: SiteJobRow[]; total: number }>;
  /** First result wins. */
  putResult(siteId: string, result: JobResult, sealedSecret: string | null, secretUntil: Date | null): Promise<'stored' | 'already' | 'unknown'>;
  /** Hands back the sealed secret and clears it in one statement; null when none is left. */
  takeSecret(siteId: string, jobId: string): Promise<{ secret: string; requestedById: string | null; requestedByName: string } | null>;
  deleteExpiredSecrets(now: Date): Promise<number>;
}
export interface ReceivedJobStore {
  /** Inserts jobs not seen before as waiting. Never touches a job it already has. */
  receive(jobs: SiteJob[]): Promise<string[]>;             // ids that were new
  list(): Promise<ReceivedJobRow[]>;
  get(id: string): Promise<ReceivedJobRow | undefined>;
  start(id: string): Promise<boolean>;                    // waiting -> running
  finish(id: string, state: 'done' | 'failed' | 'declined', result: unknown, resultAt: string, sealedSecret: string | null): Promise<boolean>;
  unsent(): Promise<ReceivedJobRow[]>;
  markSent(id: string, resultAt: string): Promise<void>;  // also clears secret
  recoverInterrupted(result: unknown, resultAt: string): Promise<number>; // running -> failed
}
```

`SiteJobRow` and `ReceivedJobRow` carry every column except `secret`. `takeSecret` is an update
that sets `secret = null` where it is not null and returns the old value, so two reveals cannot
both get it. The list `list` uses `ORDER BY created_at DESC, id` so paging is stable.

- [ ] **Step 1: Write the failing tests:** both tables exist after migrate; `putResult` keeps the
  first result and answers `already` to a second with a different outcome; `takeSecret` returns the
  secret once and null after; `deleteExpiredSecrets` clears only past `secret_until`; `receive`
  does not reset a running or finished job; `start` refuses a job not waiting; no row from `list`
  has a `secret` field.
- [ ] **Step 2: Run** `pnpm --filter @openldr/db exec vitest run src/site-job-store.test.ts src/received-job-store.test.ts src/migrations.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Every state change is one conditional statement, as in
  `received-plan-store.ts`.
- [ ] **Step 4: Run** the same command and the db and bootstrap typechecks. Expected: PASS.
- [ ] **Step 5: Live test** `site-job-store.live.test.ts`, on the pattern of
  `site-plan-store.live.test.ts`: two stores call `takeSecret` at once, 25 times; exactly one gets
  the secret each time. Run it on a throwaway postgres:16 capped at 512 MB. Expected: PASS, exit 0.
- [ ] **Step 6: Commit** `feat(db): central's job list and the site's received jobs`.

### Task 3: Central: add jobs, serve them, take results

**Files:**
- Create: `packages/bootstrap/src/site-jobs.ts`, `site-jobs.test.ts`
- Modify: `apps/server/src/sync-routes.ts` (`POST /api/sync/jobs`, `POST /api/sync/job-result`),
  `apps/server/src/settings-routes.ts` (`GET` and `POST /api/settings/sync/sites/:siteId/jobs`,
  `POST .../jobs/:jobId/password`), their tests

**Interfaces:**
- Produces:

```ts
export class TooManyJobsError extends Error {}     // 409
export class PasswordGoneError extends Error {}    // 410
export class NotYourPasswordError extends Error {} // 403
export async function addSiteJob(ctx, siteId: string, input: unknown, actor: AuditActor): Promise<SiteJob>; // audits central.job.add
export async function listSiteJobs(ctx, siteId: string, page): Promise<{ rows: SiteJobView[]; total: number }>;
export async function serveJobs(ctx, siteId: string): Promise<SiteJob[]>;
export async function takeJobResult(ctx, siteId: string, raw: unknown): Promise<'stored' | 'already' | 'invalid'>; // audits central.job.result
export async function revealJobPassword(ctx, siteId: string, jobId: string, actor: AuditActor): Promise<string>; // audits central.job.password_shown, never the value
```

`SiteJobView` adds `passwordWaiting: boolean` and `passwordFor: string | null`, never the password.
`takeJobResult` seals `temporaryPassword` with `ctx.encryptSecret` and stores it with
`secret_until = now + 7 days`. `listSiteJobs` and `takeJobResult` first run
`deleteExpiredSecrets`. Machine routes use `sitePrincipal`; settings routes use `central.manage`.
Errors map to 400 (invalid), 404 (site), 409 (too many), 403 and 410.

- [ ] **Step 1: Write the failing tests:** add refuses a revoked site, a bad job and the 51st open
  job; serve returns only that site's waiting jobs; a result for another site's job is `invalid`; a
  repeat result is `already` and keeps the first password; reveal by the requester returns it once,
  then 410; reveal by another user is 403; 7 days later (injected clock) reveal is 410; no audit row
  and no logger call holds the password (spy on the logger, read the audit rows).
- [ ] **Step 2: Run** the bootstrap and server test files. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them, the server lint and both typechecks. Expected: PASS.
- [ ] **Step 5: Commit** `feat(central): user jobs for a site, served to it, and their results`.

### Task 4: The site fetches jobs and sends results

**Files:**
- Create: `packages/bootstrap/src/site-job-runner.ts`, `site-job-runner.test.ts`
- Modify: `packages/bootstrap/src/sync-runtime.ts` and `packages/bootstrap/src/index.ts` (wire it
  beside `buildPlan`, in the server only, through `siteReportBuilderFor`)

Behaviour: on each cycle, after the plan step, send every unsent result (unsealing its password),
mark it sent on `stored` or `already`, then fetch open jobs and `receive` them. A 404 from an older
central is logged once at debug, as for plans. Nothing here runs a job. A new job calls the same
`onNew` hook the notice uses. A failure here never fails the sync cycle.

- [ ] **Step 1: Write the failing tests:** a result is re-sent until central acknowledges it; after
  acknowledgement the site's sealed secret is gone; a job central no longer lists stays in the
  site's list; a 404 is logged once at debug; a fetch failure returns `drained`.
- [ ] **Step 2: Run** `pnpm --filter @openldr/bootstrap exec vitest run src/site-job-runner.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command and the bootstrap typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sync): a site fetches its user jobs and reports each outcome`.

### Task 5: The site runs a job on approval

**Files:**
- Create: `packages/bootstrap/src/run-site-job.ts`, `run-site-job.test.ts`
- Modify: `packages/bootstrap/src/index.ts` (exports; `recoverInterruptedJobs` at server start,
  under slice 2's apply lock), `packages/bootstrap/src/notifications.ts` (count waiting jobs)

**Interfaces:**
- Produces:

```ts
export interface JobApprover { id: string | null; name: string; capabilities: string[] | 'all'; auditActor?: AuditActor }
export class StaleJobError extends Error {}      // not waiting, or busy: 409
export class JobNotAllowedError extends Error {} // approver lacks users.manage or users.reset_password: 403
export async function approveSiteJob(deps: JobDeps, jobId: string, approver: JobApprover): Promise<{ result: JobResult; temporaryPassword: string | null }>;
export async function declineSiteJob(deps: JobDeps, jobId: string, approver: Omit<JobApprover, 'capabilities'>): Promise<JobResult>;
export function jobDeps(ctx: AppContext): JobDeps;
```

Each kind, through the ports the Users page uses (call 11):
- `add_user`: refuse when `ctx.roles.getBySlug(role)` is missing or the username exists (users row
  or exact directory match). Then `ctx.auth.directory.create({ username, firstName: name, email,
  roles: [role], password, temporaryPassword: true })`. Audit `user.create` with
  `metadata.requestedBy`.
- `disable_user`: find the account (call 6), then `setAccountStatus(ctx, target, false, actor)`.
- `reset_password`: find the account, then `ctx.auth.resetPassword(subject, password, true)` and
  `ctx.auth.forceLogout(subject)`. Audit `user.reset_password` without the value.

Any failure becomes a `failed` result with a plain error. A job never stays `running`.

- [ ] **Step 1: Write the failing tests:** each kind against a stub directory, shaped once as local
  sign-in and once as Keycloak; a missing role; an existing username; an unknown user for disable
  and reset; an approver without `users.manage` gets `JobNotAllowedError` and the job stays
  waiting; two approvals at once, one runs and the other gets `StaleJobError`; the password appears
  in the return value and the sealed column, never in the result JSON, the audit or a logger call;
  a `running` job at start becomes `failed`; the notice counts a waiting job.
- [ ] **Step 2: Run** `pnpm --filter @openldr/bootstrap exec vitest run src/run-site-job.test.ts src/notifications.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command and the bootstrap typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(central): a site admin approves a user job and it runs`.

### Task 6: Site routes and CLI

**Files:**
- Modify: `apps/server/src/central-changes-routes.ts` (`GET` adds `jobs`;
  `POST /api/central-changes/jobs/:jobId/approve` and `/decline`), its test
- Modify: `packages/cli/src/central.ts`, `program.ts`, `command-meta.ts` and their tests (site side:
  `central changes` lists jobs; `central approve-job <jobId>`, `central decline-job <jobId>`)
- Modify: `packages/cli/src/sync.ts` and its test (central side: `sync job list <siteId>`,
  `sync job add-user <siteId> <username> --role <slug> [--name] [--email]`,
  `sync job disable-user <siteId> <username>`, `sync job reset-password <siteId> <username>`,
  `sync job password <siteId> <jobId>`)

The approve answer is `{ result, temporaryPassword }`, the only site route that carries the
password. `central approve-job` prints it once, with a line saying it will not be shown again.
`sync job password` prints it once. `disable-user` and `reset-password` refuse without `--force`,
per AGENTS.md section 6. Text from central or a site goes through the CLI's `safe()` escape.

- [ ] **Step 1: Write the failing tests** for each route and command: 403 for an approver without
  `users.manage`, 409 for a stale job, the `GET` never holding a password, `--force` refusals.
- [ ] **Step 2: Run** the server route test and the CLI tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** them, the server lint and the CLI and server typechecks. Expected: PASS.
- [ ] **Step 5: Commit** `feat(cli): user jobs at central and at the site`.

### Task 7: Studio at central: the Users tab

**Files:**
- Modify: `apps/studio/src/api.ts`, `apps/studio/src/pages/settings/SiteReportSheet.tsx` (a third tab)
- Create: `apps/studio/src/pages/settings/SiteJobsTab.tsx`, `SiteJobsTab.test.tsx`
- Modify: `apps/studio/src/i18n/{en,fr,pt}.ts`

Behaviour: a paginated table of the site's jobs: what, username, role, state, asked by, when, and
the failure reason. The tab's `⋯`, beside the tabs as the Plan tab's, holds Add user, Disable user
and Reset password. Each opens a small sheet, label left, with its own `⋯` holding Send and Cancel.
A row whose password waits for the current user has Show password in its `⋯`. It opens a sheet
with the password and a copy button; closing it says the password is gone. Disable and reset ask
through `ConfirmDialog` (a confirm prompt, allowed by AGENTS.md section 5). Results go in toasts.
Secondary columns hide below `sm`, so each row's `⋯` stays on a phone screen.

- [ ] **Step 1: Write the failing tests:** the list and its pagination; each sheet sends the right
  body; Show password is offered only to the requester; it calls the route once, and a second open
  says it is gone; a toast for too many jobs.
- [ ] **Step 2: Run** `pnpm --filter @openldr/studio exec vitest run src/pages/settings/SiteJobsTab.test.tsx src/pages/settings/SiteReportSheet.test.tsx src/i18n`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command and the Studio typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(studio): ask a site to add, disable or reset a user`.

### Task 8: Studio at the site: jobs on Central changes

**Files:**
- Modify: `apps/studio/src/pages/settings/CentralChanges.tsx`, its test, `api.ts`, i18n
- Create: `apps/studio/src/pages/settings/TemporaryPasswordSheet.tsx` and its test

Behaviour: below the plan row, one row per job: what in plain words ("Add user ana as Lab
Technician"), asked by, when, state. The row's `⋯` holds Approve and Decline while waiting. Approve
asks through `ConfirmDialog`. After an approved add or reset, `TemporaryPasswordSheet` shows the
password once, with a copy button. The table paginates, and the row's `⋯` stays on a 375 px screen.

- [ ] **Step 1: Write the failing tests:** job rows and menu items per state; approve shows the
  password sheet; decline toasts; a 403 says "you also need permission to manage users"; a 409
  reloads.
- [ ] **Step 2: Run** `pnpm --filter @openldr/studio exec vitest run src/pages/settings/CentralChanges.test.tsx src/pages/settings/TemporaryPasswordSheet.test.tsx src/i18n`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command and the Studio typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(studio): a site admin approves user jobs from central`.

### Task 9: Docs in en, fr and pt

**Files:**
- Modify: `apps/studio/src/docs/0.1.8/{en,fr,pt}/central-changes.md` (a section "Approve a user
  request"), `.../sync.md` (a section "Ask a site to add or reset a user"),
  `apps/web/src/docs/0.1.8/{en,fr,pt}/lab-setups.md` (one line)

Content: the three kinds; nothing happens without the site admin; the approver also needs user
permissions; where each person sees the password and that it is shown once; the 7-day limit; the
CLI commands. Every bold label matches a Studio string. fr and pt say "le central" and "o central",
as the capability labels do.

- [ ] **Step 1: Write** en, then fr and pt with the same headings.
- [ ] **Step 2: Run** `pnpm --filter @openldr/studio exec vitest run src/docs` and `pnpm --filter @openldr/web test`. Expected: PASS.
- [ ] **Step 3: Commit** `docs: user jobs from central, in en, fr and pt`.

### Task 10: Gate and a two-install check

- [ ] **Step 1: Run the full gate.** Expected: both commands exit 0. A timeout in a package this
  branch does not touch is re-run alone and reported, and the full command is re-run until it exits 0.
- [ ] **Step 2: Ask the operator** before the live check, with the slice 2 setup: a branch central
  on 3300 with a scratch Postgres and the dev Keycloak for logins only, and a branch launcher site
  on 3301.
- [ ] **Step 3: Live check.** At central, add user `jobs-test` with a role the site has. At the
  site, approve; sign in as `jobs-test` with the shown password and change it. At central, reveal
  the password as the requester; a second reveal is refused; another user is refused. Reset the
  password, then disable the account, approving each at the site; the disabled account cannot sign
  in. Add a user with a role the site lacks; central shows the reason. Set a job to `running` in the
  site database and restart the site; it becomes failed.
- [ ] **Step 4: Report** what passed, with output, and put the screenshots on the screenshots page.
  Say what was not shown: Keycloak sign-in at a site.
- [ ] **Step 5: Teardown.** Revoke the test site with the CLI's real flags (check `--help` first),
  check its Keycloak client is gone, stop servers by PID, remove containers, delete secrets from the
  scratchpad.
- [ ] **Step 6: After the operator merges**, run `pnpm make:changelog` and commit
  `apps/web/src/landing/changelog.json`.
