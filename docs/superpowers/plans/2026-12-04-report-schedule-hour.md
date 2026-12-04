# Report schedules at a chosen hour and timezone: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each report schedule runs at its own hour in its own named timezone, from Studio and from five new CLI commands, and an edit never makes a schedule run twice.

**Architecture:** The zone maths lives in `@openldr/reporting` (`schedule-period.ts`), built on `Intl.DateTimeFormat` only. The schedule create, change, remove and run logic moves out of the route handlers into one `@openldr/bootstrap` service, which both the routes and the CLI call. Each due event carries the time it was armed for, and the runner claims that time in one conditional update, so a stale or doubled event does nothing.

**Tech Stack:** TypeScript, Kysely migrations, Fastify routes with zod, commander CLI, React with shadcn in Studio, vitest with pg-mem.

**Spec:** `docs/superpowers/specs/2026-12-04-report-schedule-hour-design.md`

## Global Constraints

- Hours are whole hours 0 to 23. No minutes. One run a day at most. Frequencies stay daily, weekly, monthly, quarterly.
- Timezones are IANA names (`Africa/Maputo`), never offsets. A name is valid when `new Intl.DateTimeFormat('en', { timeZone })` does not throw.
- Existing schedules get `run_hour = 6` and `timezone = 'UTC'` and must fire at exactly the same instants as today.
- A new Studio schedule starts with the browser's zone and hour 6.
- The report's `from` and `to` are the local calendar dates in the schedule's zone. `period_start` and `period_end` hold those dates as UTC midnight and UTC 23:59:59.999, the same encoding as today.
- A summer-time gap or repeated hour runs once, at the first valid instant at or after the chosen local hour.
- No new npm dependency for timezones.
- AGENTS.md section 5 for Studio, section 6 for CLI parity, docs in en, fr, pt, mobile at 375 px, changelog after merge.
- Plain words in UI and docs, no em dashes.

## Review Focus

1. A run between 00:00 and 03:00 local in a zone east of UTC (Africa/Dar_es_Salaam, 01:00): "yesterday" is the local yesterday, not the UTC one. Test in Task 1.
2. Europe/Lisbon on the spring change (hour 1 does not exist) and the autumn change (hour 1 happens twice): one run each, at the first valid instant. Test in Task 1.
3. Due events already queued before the upgrade carry no `dueAt`. Each must still run once, and an old duplicate must not. Test in Task 3.
4. Two due events armed for the same instant (edit the hour and edit it back) run once. Test in Task 3.
5. Weekly on Monday at 06:00 Pacific/Auckland: that is 18:00 Sunday UTC, and the run must still be Monday local. Test in Task 1.

---

### Task 1: Zone-aware next run and period

**Files:**
- Modify: `packages/reporting/src/schedule-period.ts`
- Test: `packages/reporting/src/schedule-period.test.ts`

**Interfaces:**
- Produces:
  - `interface ScheduleTiming { frequency: ScheduleFrequency; dayOfWeek: number | null; dayOfMonth: number | null; runHour: number; timeZone: string }`
  - `nextRunAt(timing: ScheduleTiming, from: Date): Date`. This replaces the positional signature.
  - `periodFor(frequency: ScheduleFrequency, runAt: Date, timeZone: string): { start: Date; end: Date }`. The local dates are encoded as UTC midnight and 23:59:59.999.
  - `isValidTimeZone(tz: string): boolean`
  - All of these are exported from `@openldr/reporting`.

- [ ] **Step 1: Write the failing tests.** Keep every existing test, rewritten to the new signatures with `runHour: 6, timeZone: 'UTC'`. Their expected instants must not change. Then add these:
  - `utc_hour_6_matches_the_old_instants`: daily, weekly (dow 1) and monthly (dom 15) from `2026-03-10T12:00Z` give `2026-03-11T06:00Z`, `2026-03-16T06:00Z` and `2026-04-15T06:00Z`.
  - `daily_at_7_in_maputo_is_05_utc`: from `2026-06-01T10:00Z`, the result is `2026-06-02T05:00:00Z`.
  - `run_at_01_dar_es_salaam_covers_the_local_yesterday`: `periodFor('daily', new Date('2026-06-01T22:00Z'), 'Africa/Dar_es_Salaam')` gives the `start` date `2026-06-01`. That instant is 01:00 on 2 June local.
  - `weekly_monday_in_auckland_follows_the_local_weekday`: timing weekly, dow 1, hour 6, `Pacific/Auckland`, from `2026-06-01T00:00Z`. The result is `2026-06-07T18:00:00Z`, which is 06:00 on Monday 8 June local.
  - `lisbon_spring_gap_runs_at_the_first_valid_instant`: daily, hour 1, `Europe/Lisbon`, from `2026-03-28T12:00Z`. The result is `2026-03-29T01:00:00Z`, which is 02:00 WEST.
  - `lisbon_autumn_repeat_runs_once_at_the_first_occurrence`: daily, hour 1, from `2026-10-24T12:00Z`. The result is `2026-10-25T00:00:00Z`, which is 01:00 WEST.
  - `monthly_period_in_maputo_is_the_local_previous_month`: `periodFor('monthly', new Date('2026-07-01T04:00Z'), 'Africa/Maputo')` gives start `2026-06-01` and end `2026-06-30`.
  - `isValidTimeZone`: true for `Africa/Maputo` and `UTC`. False for `Mars/Base`, `+03:00` and the empty string.
- [ ] **Step 2: Run them.** `pnpm --filter @openldr/reporting exec vitest run src/schedule-period.test.ts`. Expected: FAIL. The new signature and functions do not exist yet.
- [ ] **Step 3: Implement.** Read the local parts with `Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year, month, day, hour, minute, weekday })`. Do the calendar steps on local dates, exactly as the old code does on UTC dates: daily is local date + 1; weekly is `((target - localDow) + 7) % 7 || 7`; monthly is next month on `min(dom, 28)`; quarterly is the first day of the next quarter. To turn a local date and hour into an instant, guess the UTC instant, correct it by the zone offset twice, and when the local hour does not exist, step forward one hour at a time until it does. On a repeated hour, take the earlier instant. `periodFor` works out `runAt`'s local date in the zone, then applies today's arithmetic to that date as a UTC date.
- [ ] **Step 4: Run the tests.** Same command. Expected: PASS, with the old tests unchanged in their expected values.
- [ ] **Step 5: Commit.** `feat(reporting): schedule run hour and timezone in the period maths`

### Task 2: Store fields and the due claim

**Files:**
- Create: `packages/db/src/migrations/internal/152_report_schedule_hour.ts`, with a test beside it
- Modify: `packages/db/src/migrations/internal/index.ts`, `packages/db/src/schema/internal.ts`, `packages/db/src/report-schedule-store.ts`
- Test: `packages/db/src/report-schedule-store.test.ts` (create it if there is none, using the pg-mem helper the 026 migration test uses)

**Interfaces:**
- Produces:
  - `ScheduleRecord`, `NewSchedule` and `SchedulePatch` gain `runHour: number` and `timeZone: string`. They are optional in `SchedulePatch`.
  - `claimDue(id: string, dueAt: Date): Promise<boolean>`. In one statement it sets `next_due_at = NULL` where `id = ? AND next_due_at = dueAt`, and returns whether a row changed.

- [ ] **Step 1: Write the failing tests.**
  - The migration test: a row inserted before the migration reads back `run_hour 6`, `timezone 'UTC'`.
  - The store tests:
    - `create_and_get_round_trip_run_hour_and_time_zone`.
    - `update_changes_run_hour_and_time_zone`.
    - `claimDue_wins_once_for_the_armed_time`: the first call returns true and the second returns false.
    - `claimDue_refuses_a_time_that_is_not_armed`: it returns false, and `next_due_at` is unchanged.
- [ ] **Step 2: Run them.** `pnpm --filter @openldr/db exec vitest run src/migrations/internal/152_report_schedule_hour.test.ts src/report-schedule-store.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Migration 152 adds `run_hour smallint not null default 6` and `timezone text not null default 'UTC'` to `report_schedules`. Its down step drops both.
  - Before you commit, run this check across every local and remote branch: `git ls-tree -r <branch> -- packages/db/src/migrations/internal | grep /152_`. It must find nothing.
- [ ] **Step 4: Run the tests.** Same command. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(db): report schedule hour, timezone and due claim (migration 152)`

### Task 3: One schedule service in bootstrap, and a scheduler that never runs twice

**Files:**
- Create: `packages/bootstrap/src/report-schedules.ts`, `packages/bootstrap/src/report-schedules.test.ts`
- Modify: `packages/bootstrap/src/report-scheduler.ts`, its test, `packages/bootstrap/src/index.ts` (build the service on the app context as `ctx.reportScheduleService`, and export it)

**Interfaces:**
- Consumes: Task 1's `nextRunAt`, `periodFor` and `isValidTimeZone`. Task 2's `claimDue` and the new fields.
- Produces:
  - `class ScheduleRuleError extends Error`.
  - `interface ScheduleInput { frequency: ScheduleFrequency; dayOfWeek?: number | null; dayOfMonth?: number | null; outputFormat: ScheduleOutputFormat; params?: Record<string, string>; runHour?: number; timeZone?: string }`. The service default is `runHour` 6 and `timeZone` `'UTC'`.
  - `interface ReportScheduleService`, with these methods:
    - `list(opts: { reportId?: string; limit: number; offset: number }): Promise<{ schedules: ScheduleRecord[]; total: number }>`
    - `get(id: string): Promise<ScheduleRecord | null>`
    - `add(reportId: string, input: ScheduleInput, actor: AuditActor): Promise<ScheduleRecord>`
    - `change(id: string, patch: Partial<ScheduleInput> & { enabled?: boolean }, actor: AuditActor): Promise<ScheduleRecord>`
    - `remove(id: string, actor: AuditActor): Promise<boolean>`
    - `runNow(id: string, actor: AuditActor, opts?: { wait?: boolean }): Promise<void>`
  - The due event payload becomes `{ scheduleId: string; dueAt: string }`, where `dueAt` is an ISO string.
  - The audit actions are `report.schedule.create`, `report.schedule.update`, `report.schedule.delete` and `report.schedule.run`, each with entityType `report-schedule`.

- [ ] **Step 1: Write the failing tests.**
  - Service tests:
    - `add_refuses_hour_24_and_an_unknown_zone_and_writes_nothing`.
    - `add_arms_one_due_event_with_its_dueAt`.
    - `add_refuses_an_unknown_report`.
    - `change_of_hour_rearms_and_the_old_event_is_skipped`. Fire both events; `runDue` runs once.
    - `change_of_format_only_does_not_rearm`.
    - `enable_after_disable_arms_a_new_due_event`. Today a re-enabled schedule waits for a restart to run again, and the service fixes that because it is the same code path.
    - `each_change_writes_one_audit_event_with_the_actor`.
  - Scheduler tests:
    - `two_events_with_the_same_dueAt_run_once`.
    - `an_event_without_dueAt_runs_when_the_schedule_is_due_and_is_skipped_when_next_due_is_in_the_future`. Use a 60-second leeway.
    - `old_schedule_runs_at_06_utc_and_rearms_at_06_utc`.
    - `run_at_01_dar_es_salaam_sends_the_local_yesterday_as_from_and_to`.
    - `a_disabled_schedule_is_skipped_without_claiming`.
- [ ] **Step 2: Run them.** `pnpm --filter @openldr/bootstrap exec vitest run src/report-schedules.test.ts src/report-scheduler.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Write the service, and route every `nextRunAt` and `periodFor` call through the schedule's own timing.
  - In `registerRunner`:
    - read the schedule;
    - if it is missing or disabled, return;
    - choose the instant to claim: the event's `dueAt`, or else, for a legacy event, the stored `nextDueAt` when it is at or before now plus 60 s;
    - when `claimDue` returns false, return;
    - otherwise run, then re-arm with a `dueAt`.
  - `reconcile` publishes with a `dueAt` too.
  - `runNow` never claims.
  - For audit, the service takes `recordAuditEvent` from bootstrap. The actor is whatever the caller passes.
- [ ] **Step 4: Run the tests.** Same command, then the whole bootstrap suite. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(bootstrap): report schedule service with hour, timezone and a due claim`

### Task 4: Routes call the service

**Files:**
- Modify: `apps/server/src/reports-routes.ts:17-36` (the schemas) and `:123-177` (the handlers)
- Test: the existing reports routes test file (find it with `grep -l "reports/schedules" apps/server/src/*.test.ts`)

**Interfaces:**
- Consumes: Task 3's `ctx.reportScheduleService` and `ScheduleRuleError`.
- Produces: the wire fields `runHour` and `timeZone` on schedule create, patch and get. A `ScheduleRuleError` becomes a 400 with its message.

- [ ] **Step 1: Write the failing tests.**
  - `post_with_runHour_7_and_Africa_Maputo_returns_them_and_next_due_is_05_utc`.
  - `post_refuses_runHour_24_with_400`.
  - `post_refuses_timeZone_Mars_Base_with_400`.
  - `patch_runHour_returns_the_new_next_due`.
  - `post_without_the_new_fields_stores_6_and_UTC`.
  - `schedule_mutations_write_audit_rows_with_the_request_actor`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Add `runHour: z.number().int().min(0).max(23).optional()` and `timeZone: z.string().min(1).max(64).optional()` to both schemas.
  - The handlers call the service, with the actor from `actorFromRequest(req)` (`apps/server/src/audit-helper.ts`).
  - The run route passes `{ wait: false }` and keeps its 202.
  - Keep `return await` on every reply, per the lint rule.
- [ ] **Step 4: Run the tests.** Run the routes tests, then `pnpm --filter @openldr/server exec tsc --noEmit` and the server lint. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(server): schedule routes take an hour and timezone through the shared service`

### Task 5: `openldr report schedules` commands

**Files:**
- Create: `packages/cli/src/report-schedules.ts`, with a test beside it
- Modify: `packages/cli/src/program.ts` (register under the existing `report` command), `packages/cli/src/command-meta.ts`

**Interfaces:**
- Consumes: Task 3's service through `createAppContext`, plus `cliActor()`.
- Produces: these five commands.
  - `report schedules list [--report <id>] [--json]` needs `reports.view`.
  - `report schedules add <report-id> --frequency <f> --format <csv|xlsx|pdf> [--day-of-week <0-6>] [--day-of-month <1-28>] [--hour <0-23>] [--timezone <zone>] [--param k=v...] [--json]` needs `reports.edit_templates`.
  - `report schedules change <schedule-id> [the same timing and format flags] [--enable | --disable] [--json]` needs `reports.edit_templates`.
  - `report schedules remove <schedule-id> --force` needs `reports.edit_templates` and is marked destructive.
  - `report schedules run <schedule-id> [--json]` needs `reports.edit_templates`. It waits for the run and prints the run's status, rows and period.

- [ ] **Step 1: Write the failing tests.** Mock the app context the way `query-dataset.test.ts` does.
  - `add_defaults_the_zone_to_the_machine_zone_and_hour_6`.
  - `add_with_hour_25_exits_1_and_writes_nothing`.
  - `remove_without_force_exits_1`.
  - `list_json_prints_one_array_with_runHour_and_timeZone`.
  - `run_waits_and_exits_1_when_the_run_failed`.
  - `each_mutation_audits_through_cliActor`.
  - `a_served_caller_without_reports_edit_templates_is_refused`.
  - Also extend the command-meta test so all five keys exist with the capabilities above.
- [ ] **Step 2: Run them.** `pnpm --filter @openldr/cli exec vitest run src/report-schedules.test.ts src/command-meta.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The CLI's default zone is `Intl.DateTimeFormat().resolvedOptions().timeZone`, the machine's zone. This matches the browser default in Studio.
  - A `ScheduleRuleError` prints `report schedules <verb> failed: <message>` and exits 1.
  - Under `--json`, a failure prints `{ "error": "..." }`, with exactly one JSON value on stdout.
- [ ] **Step 4: Run the tests.** Same command, then `pnpm --filter @openldr/cli exec tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(cli): openldr report schedules list, add, change, remove, run`

### Task 6: Studio form and list

**Files:**
- Modify: `apps/studio/src/reports/ScheduleDialog.tsx`, `apps/studio/src/reports/ReportSchedulesDrawer.tsx`, the api types for schedules, and `apps/studio/src/i18n/{en,fr,pt}.ts`
- Test: `ScheduleDialog.test.tsx`, `ReportSchedulesDrawer.test.tsx`

**Interfaces:**
- Consumes: Task 4's wire fields.

- [ ] **Step 1: Write the failing tests.**
  - `new_schedule_defaults_to_the_browser_zone_and_hour_06`.
  - `saving_sends_runHour_and_timeZone`.
  - `editing_shows_the_stored_hour_and_zone`.
  - `zone_list_filters_as_you_type`.
  - `list_shows_08_00_africa_dar_es_salaam_and_the_viewer_time`. Set the test's own zone so the viewer time is fixed.
- [ ] **Step 2: Run them.** `cd apps/studio && pnpm exec vitest run src/reports`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Hour** is a shadcn `Select` showing `00:00` to `23:00`.
  - **Timezone** is the existing `Combobox` (`components/ui/combobox.tsx`), with its options from `Intl.supportedValuesOf('timeZone')`, plus `UTC` when that list leaves it out.
  - Both fields go in the form grid with the label left and the input right.
  - The Next and Last runs show `HH:00 <zone>` and then `(<time> your time)`, the second part only when the viewer's zone differs.
  - Add i18n keys in en, fr and pt.
  - The dialog stays a Dialog. The spec lists that and leaves it out of scope.
- [ ] **Step 4: Run the tests.** Same command, then `pnpm --filter @openldr/studio exec tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(studio): schedule hour and timezone in the form and list`

### Task 7: Guides, a live check, and the phone view

**Files:**
- Modify: `apps/studio/src/docs/0.1.8/{en,fr,pt}/reports.md` (the "Understand schedule time and date windows" section, and line 413's "06:00 UTC" statement), and `apps/web/src/docs/**/cli.md` in en, fr and pt

- [ ] **Step 1: Write the guides.**
  - The Reports guide says the following:
    - each schedule runs at its own hour in its own zone;
    - a new schedule starts with your browser's zone;
    - the dates follow that zone;
    - a summer-time change runs once;
    - old schedules keep 06:00 UTC.
  - The web CLI guide lists the five commands with one example each.
- [ ] **Step 2: Live check on a branch install.**
  - Install from this branch, with its own databases and ports, and say so first. The dev stack runs main.
  - Make a schedule at the current hour plus one, in `Africa/Dar_es_Salaam`, through the CLI. Confirm `next_due_at` in the database.
  - Change its hour, and confirm a single run when the time comes. Running it with `run` is enough for the period check.
  - Check the Studio form and list on desktop, and at 375 px, with screenshots.
- [ ] **Step 3: Full gate.** `pnpm turbo run test --force --concurrency=2 --continue` and `pnpm turbo run typecheck --force --concurrency=2`. Expected: green, or only the known load timeouts, each of which passes when rerun alone.
- [ ] **Step 4: Commit.** `docs: schedule hour and timezone, and the report schedules commands`
- [ ] **After the merge to main (with the operator's OK):** run `pnpm make:changelog` and commit `apps/web/src/landing/changelog.json`.

## Seen, not in scope

- `ScheduleDialog.tsx` is a Dialog. AGENTS.md section 5 asks for a Sheet.
- The schedule routes write no audit rows today. The shared service adds them for both the routes and the CLI, because the CLI must audit and they share one code path.
