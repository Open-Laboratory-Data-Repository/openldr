# Report schedules at a chosen hour and timezone: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each report schedule runs at its own hour in its own named timezone, from Studio and from five new CLI commands. An edit never makes a schedule run twice, and a crash never loses a run.

**Architecture:**
- The zone maths lives in `@openldr/reporting` (`schedule-period.ts`), built on `Intl.DateTimeFormat` only.
- The schedule logic moves out of the route handlers into one `@openldr/bootstrap` service. That covers create, change, remove and run, and both the routes and the CLI call it.
- Each due event carries the instant it was armed for (`dueAt`).
- A scheduled run is a row in `report_schedule_runs`, unique on `(schedule_id, due_at)`. Inserting that row is the claim, so only one event can run an occurrence.
- An occurrence left as `running` by a crash is picked up again at startup.

**Tech Stack:** TypeScript, Kysely migrations, Fastify routes with zod, commander CLI, React with shadcn in Studio, vitest with pg-mem.

**Spec:** `docs/superpowers/specs/2026-12-04-report-schedule-hour-design.md`

## Global Constraints

- Hours are whole hours 0 to 23. No minutes in the setting. One run a day at most. The frequencies stay daily, weekly, monthly and quarterly.
- Timezones are IANA names such as `Africa/Maputo`, `UTC` or `Etc/GMT-3`, never offsets.
  - A name is valid when it matches `^[A-Za-z][A-Za-z0-9_+\-]*(\/[A-Za-z0-9_+\-]+)*$` and `new Intl.DateTimeFormat('en', { timeZone })` does not throw.
  - Node accepts `+03:00` in `Intl`, so the pattern is what refuses it.
- Existing schedules get `run_hour = 6` and `timezone = 'UTC'`. They must fire at exactly the same instants as today.
- A new Studio schedule starts with the browser's zone and hour 6. A new CLI schedule starts with the machine's zone and hour 6.
- **The first run is in the next period, as today.** Daily means tomorrow, weekly means the next chosen weekday at least one day ahead, and so on. This holds even when the chosen hour is still ahead today.
- A scheduled run picks its report dates from its `dueAt`, never from the clock. A manual run picks them from the clock.
  - The `from` and `to` are local calendar dates in the schedule's zone.
  - `period_start` and `period_end` hold those dates as UTC midnight and UTC 23:59:59.999, the same encoding as today.
- When the chosen local time does not exist because of a summer-time change, the run happens at the first instant whose local time is at or after it. That may be a half-hour later, as on Lord Howe. A repeated hour runs once, at the earlier instant.
- Next and Last show the real stored instant, formatted in the schedule's zone. They never show a made-up `HH:00`.
- A missing report or schedule stays `RP0002` (404). Invalid timing is a 400.
- No new npm dependency for timezones.
- Follow AGENTS.md section 5 for Studio and section 6 for CLI parity. Docs go in en, fr and pt. Check mobile at 375 px. Run the changelog after the merge.
- Plain words in UI and docs, no em dashes.

## Review Focus

1. The worker dies after the claim and before the run finishes. On the next start, the occurrence runs once, not zero or two times. Test in Task 3.
2. The worker dies after the next time is saved but before its event is published. On the next start, reconcile publishes it. Test in Task 3.
3. An edit lands while a run is re-arming. The edit's time wins. Test in Task 3.
4. A run at 01:00 in Africa/Dar_es_Salaam, or an event delivered late across local midnight, still covers the local day before its `dueAt`. Test in Tasks 1 and 3.
5. Summer-time changes:
   - the Lisbon spring gap, where 01:00 does not exist;
   - the Lisbon autumn repeat, where 01:00 happens twice;
   - the Lord Howe half-hour gap, where 02:00 becomes 02:30.

   Each runs once, at the right instant. Test in Task 1.

---

### Task 1: Zone-aware next run and period

**Files:**
- Modify: `packages/reporting/src/schedule-period.ts`
- Test: `packages/reporting/src/schedule-period.test.ts`

**Interfaces:**
- Produces:
  - `interface ScheduleTiming { frequency: ScheduleFrequency; dayOfWeek: number | null; dayOfMonth: number | null; runHour: number; timeZone: string }`
  - `nextRunAt(timing: ScheduleTiming, from: Date): Date`. This replaces the positional signature.
  - `periodFor(frequency: ScheduleFrequency, at: Date, timeZone: string): { start: Date; end: Date }`. The local dates are encoded as UTC midnight and 23:59:59.999.
  - `isValidTimeZone(tz: string): boolean`
  - `formatInZone(at: Date, timeZone: string): string`, which gives `YYYY-MM-DD HH:mm`.
  - All of these are exported from `@openldr/reporting`.

- [ ] **Step 1: Write the failing tests.** Keep every existing test, rewritten to the new signatures with `runHour: 6, timeZone: 'UTC'`. Their expected instants must not change. Then add these:
  - `utc_hour_6_matches_the_old_instants`: daily, weekly (dow 1) and monthly (dom 15) from `2026-03-10T12:00Z` give `2026-03-11T06:00Z`, `2026-03-16T06:00Z` and `2026-04-15T06:00Z`.
  - `first_run_is_next_period_even_when_the_hour_is_ahead_today`: daily, hour 23, UTC, from `2026-03-10T01:00Z`, gives `2026-03-11T23:00Z`.
  - `daily_at_7_in_maputo_is_05_utc`: from `2026-06-01T10:00Z`, the result is `2026-06-02T05:00:00Z`.
  - `run_at_01_dar_es_salaam_covers_the_local_yesterday`: `periodFor('daily', new Date('2026-06-01T22:00Z'), 'Africa/Dar_es_Salaam')` gives the start `2026-06-01`.
  - `weekly_monday_in_auckland_follows_the_local_weekday`: weekly, dow 1, hour 6, `Pacific/Auckland`, from `2026-06-01T00:00Z`. The result is `2026-06-07T18:00:00Z`.
  - `lisbon_spring_gap_runs_at_the_first_valid_instant`: daily, hour 1, `Europe/Lisbon`, from `2026-03-28T12:00Z`. The result is `2026-03-29T01:00:00Z`.
  - `lisbon_autumn_repeat_runs_once_at_the_first_occurrence`: daily, hour 1, from `2026-10-24T12:00Z`. The result is `2026-10-25T00:00:00Z`.
  - `lord_howe_half_hour_gap_runs_at_02_30`: daily, hour 2, `Australia/Lord_Howe`, from `2026-10-03T00:00Z`. The result is `2026-10-03T15:30:00Z`, and `formatInZone` gives `2026-10-04 02:30`.
  - `monthly_period_in_maputo_is_the_local_previous_month`: `periodFor('monthly', new Date('2026-07-01T04:00Z'), 'Africa/Maputo')` gives the start `2026-06-01` and the end `2026-06-30`.
  - `isValidTimeZone`:
    - true for `Africa/Maputo`, `UTC` and `Etc/GMT-3`;
    - false for `Mars/Base`, `+03:00`, `-0300`, `GMT+03:00` and the empty string.
- [ ] **Step 2: Run them.** `pnpm --filter @openldr/reporting exec vitest run src/schedule-period.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Read local parts with `Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', ... })`.
  - Do the calendar steps on local dates, exactly as the old code does on UTC dates.
  - To turn a local date and hour into an instant:
    1. Take the earlier of the instants whose local time is exactly that time. Try both zone offsets around the guess.
    2. If there is none, step forward one minute at a time, at most 180 minutes, until the local time is at or after the target.
  - `periodFor` works out the local date of `at`, then applies today's arithmetic to it.
- [ ] **Step 4: Run the tests.** Same command. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(reporting): schedule run hour and timezone in the period maths`

### Task 2: Columns, occurrence claim, and run rows

**Files:**
- Create: `packages/db/src/migrations/internal/152_report_schedule_hour.ts`, with a test beside it
- Modify: `packages/db/src/migrations/internal/index.ts`, `packages/db/src/schema/internal.ts`, `packages/db/src/report-schedule-store.ts`
- Test: `packages/db/src/report-schedule-store.test.ts` (create it if missing, using the 026 test's pg-mem helper), and a live test `report-schedule-store.live.test.ts` for the transaction, gated like the other `*.live.test.ts` files

**Interfaces:**
- Produces:
  - `ScheduleRecord`, `NewSchedule` and `SchedulePatch` gain `runHour` and `timeZone`. They are optional in `SchedulePatch`.
  - `ScheduleRunRecord` gains `dueAt: Date | null`. Its `status` becomes `'running' | 'success' | 'failed'`.
  - `claimOccurrence(id: string, dueAt: Date, next: Date, run: NewRunningRun): Promise<boolean>`. In one transaction it does three things:
    1. reads the schedule `FOR UPDATE` and requires it to be enabled with `next_due_at = dueAt`;
    2. inserts the `running` row with `due_at = dueAt`, which conflicts on `(schedule_id, due_at)`;
    3. sets `next_due_at = next`.

    It returns false, and changes nothing, when any condition fails.
  - `startManualRun(run: NewRunningRun): Promise<void>`. This is a running row with `due_at` NULL.
  - `finishRun(runId: string, result: RunResult): Promise<ScheduleRunRecord>`. It sets `status`, `object_key`, `byte_size`, `row_count` and `error_message`.
  - `listInterrupted(startedBefore: Date): Promise<ScheduleRunRecord[]>`. These are scheduled rows (`due_at` not null) still `running` from before that instant.
  - `retakeInterrupted(runId: string, startedAt: Date, now: Date): Promise<boolean>`. A conditional update of `run_at` from `startedAt` to `now`, so only one process resumes a row.
  - `recordRun` stays for compatibility, but the scheduler stops using it.

- [ ] **Step 1: Write the failing tests.**
  - The migration test: an existing schedule reads back hour 6 and `UTC`. An existing run reads back `due_at` NULL.
  - The pg-mem store tests:
    - `round_trip_run_hour_and_time_zone`;
    - `claimOccurrence_inserts_a_running_row_and_moves_next_due`;
    - `claimOccurrence_twice_for_one_dueAt_returns_false_the_second_time`;
    - `claimOccurrence_refuses_when_next_due_differs_or_the_schedule_is_disabled`;
    - `finishRun_returns_the_finished_record`;
    - `listInterrupted_returns_only_scheduled_running_rows_started_before`.
  - The live test (real Postgres): `two_concurrent_claimOccurrence_for_one_dueAt_one_wins`, and a failure inside the transaction leaves `next_due_at` unchanged.
- [ ] **Step 2: Run them.** `pnpm --filter @openldr/db exec vitest run src/migrations/internal/152_report_schedule_hour.test.ts src/report-schedule-store.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Migration 152 does four things:
    - adds `run_hour smallint not null default 6` and `timezone text not null default 'UTC'` to `report_schedules`;
    - adds `due_at timestamptz` to `report_schedule_runs`;
    - adds a unique index `report_schedule_runs_occurrence_uq` on `(schedule_id, due_at)`, which lets NULLs repeat;
    - has a down step that drops all of them.
  - Before you commit, check every local and remote branch: `git ls-tree -r <branch> -- packages/db/src/migrations/internal | grep /152_` must find nothing.
- [ ] **Step 4: Run the tests.** Same command, plus the live test. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(db): report schedule hour, timezone and occurrence rows (migration 152)`

### Task 3: One schedule service, and a runner that never runs twice or loses a run

**Files:**
- Create: `packages/bootstrap/src/report-schedules.ts`, `packages/bootstrap/src/report-schedules.test.ts`
- Modify: `packages/bootstrap/src/report-scheduler.ts`, its test, and `packages/bootstrap/src/index.ts` (put the service on the app context as `ctx.reportScheduleService`, and export it)

**Interfaces:**
- Consumes: everything from Tasks 1 and 2.
- Produces:
  - `class ScheduleRuleError extends Error`, which means a 400.
  - `class ScheduleNotFoundError extends Error`, for a missing report or schedule. It maps to `RP0002`.
  - `interface ScheduleInput { frequency; dayOfWeek?; dayOfMonth?; outputFormat; params?: Record<string, string>; runHour?: number; timeZone?: string }`. The service defaults are 6 and `'UTC'`.
  - `interface ReportScheduleService`:
    - `list(opts: { reportId?: string; limit: number; offset: number })`
    - `get(id)`
    - `add(reportId, input, actor): Promise<ScheduleRecord>`
    - `change(id, patch: Partial<ScheduleInput> & { enabled?: boolean }, actor): Promise<ScheduleRecord>`
    - `remove(id, actor): Promise<boolean>`
    - `runNow(id, actor, opts: { wait: true }): Promise<ScheduleRunRecord>` and `runNow(id, actor, opts?: { wait?: false }): Promise<{ runId: string }>`
  - The due event payload is `{ scheduleId: string; dueAt?: string }`. `dueAt` is missing only on events queued before this release.
  - The audit actions are `report.schedule.create`, `report.schedule.update`, `report.schedule.delete` and `report.schedule.run`, each with entityType `report-schedule`.

- [ ] **Step 1: Write the failing tests.**
  - Service:
    - `add_refuses_hour_24_and_an_offset_zone_with_a_rule_error_and_writes_nothing`;
    - `add_for_an_unknown_report_throws_not_found`;
    - `add_arms_one_due_event_with_its_dueAt`;
    - `change_of_hour_rearms_and_the_old_event_is_skipped`: both events fire, and there is one run row;
    - `change_of_format_only_does_not_rearm`;
    - `enable_after_disable_arms_a_new_due_event`;
    - `runNow_wait_returns_its_own_run_record_even_when_another_run_finishes_first`;
    - `runNow_wait_returns_a_failed_record_instead_of_throwing`;
    - `each_change_writes_one_audit_event_with_the_actor`.
  - Runner:
    - `two_events_with_the_same_dueAt_run_once`;
    - `legacy_event_without_dueAt_uses_next_due_when_it_is_not_in_the_future_and_otherwise_does_nothing`;
    - `period_comes_from_dueAt_not_the_clock`: the event for a 00:00 Dar es Salaam daily run is delivered 30 minutes late, and `from` and `to` are still the day before `dueAt`;
    - `old_schedule_runs_at_06_utc_and_rearms_at_06_utc`;
    - `an_edit_between_claim_and_publish_keeps_the_edited_time`;
    - `a_disabled_schedule_is_skipped_and_nothing_is_claimed`.
  - Recovery, with the worker "dying" by throwing out of the run:
    - `reconcile_reruns_an_interrupted_occurrence_once_and_finishes_its_row`;
    - `reconcile_publishes_the_armed_time_even_when_it_is_in_the_future`;
    - `two_reconciles_publish_twice_but_the_occurrence_runs_once`.
- [ ] **Step 2: Run them.** `pnpm --filter @openldr/bootstrap exec vitest run src/report-schedules.test.ts src/report-scheduler.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The runner, for each `report.schedule.due` event:
    1. Read the schedule. Take `dueAt` from the event. For a legacy event, use the stored `next_due_at` when it is at or before now. Otherwise stop.
    2. Work out `next = nextRunAt(timing, dueAt)`.
    3. Call `claimOccurrence(id, dueAt, next, run)`. If it returns false, stop.
    4. Publish the next event with `availableAt: next` and `dueAt: next`.
    5. Run with `periodFor(frequency, dueAt, timeZone)`, then call `finishRun`.

    The old step that re-armed after the run, from a fresh read, is removed. The claim already moved `next_due_at`, and only when nothing had changed it.
  - Reconcile, at startup:
    1. For each enabled schedule, publish an event for its `next_due_at` as it is stored, even a future one. A schedule with none gets `nextRunAt(timing, now)` set first.
    2. For each row from `listInterrupted(processStart)`, call `retakeInterrupted`. When that succeeds, run the occurrence again with the row's `due_at` and finish the same row.

    The old "skip future times" rule goes, because the claim makes extra events harmless.
  - Manual runs call `startManualRun` and use the clock for the period.
  - The service runs everything through these paths and records audit through `recordAuditEvent`.
- [ ] **Step 4: Run the tests.** Same command, then the whole bootstrap suite. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(bootstrap): report schedule service, occurrence claim and recovery`

### Task 4: Routes call the service

**Files:**
- Modify: `apps/server/src/reports-routes.ts:17-36` (the schemas) and `:123-177` (the handlers)
- Test: the reports routes test (`grep -l "reports/schedules" apps/server/src/*.test.ts`)

**Interfaces:**
- Consumes: Task 3.
- Produces: `runHour` and `timeZone` on schedule create, patch and get. Runs gain `dueAt`.

- [ ] **Step 1: Write the failing tests.**
  - `post_with_runHour_7_and_Africa_Maputo_returns_them_and_next_due_is_05_utc_tomorrow`.
  - `post_refuses_runHour_24_and_timeZone_plus_03_00_with_400`.
  - `post_for_an_unknown_report_is_RP0002_404`.
  - `patch_of_an_unknown_schedule_is_RP0002_404`.
  - `patch_runHour_returns_the_new_next_due`.
  - `post_without_the_new_fields_stores_6_and_UTC`.
  - `run_route_still_answers_202_and_404`.
  - `schedule_mutations_write_audit_rows_with_the_request_actor`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Add `runHour: z.number().int().min(0).max(23).optional()` and `timeZone: z.string().min(1).max(64).optional()` to both schemas.
  - Map `ScheduleRuleError` to a 400 and `ScheduleNotFoundError` to `appError('RP0002', ...)`.
  - The actor comes from `actorFromRequest(req)` (`apps/server/src/audit-helper.ts`).
  - The run route calls `runNow(id, actor)` without wait, and keeps its 202 and its 404 body.
  - Keep `return await` on every reply.
- [ ] **Step 4: Run the tests.** Run the routes tests, then `pnpm --filter @openldr/server exec tsc --noEmit` and the server lint. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(server): schedule routes take an hour and timezone through the shared service`

### Task 5: `openldr report schedules` commands

**Files:**
- Create: `packages/cli/src/report-schedules.ts`, with a test beside it
- Modify: `packages/cli/src/program.ts` (under the existing `report` command), `packages/cli/src/command-meta.ts`

**Interfaces:**
- Consumes: Task 3 through `createAppContext`, and `cliActor()`.
- Produces: these five commands.
  - `report schedules list [--report <id>] [--json]` needs `reports.view`.
  - `report schedules add <report-id> --frequency <f> --format <csv|xlsx|pdf> [--day-of-week <0-6>] [--day-of-month <1-28>] [--hour <0-23>] [--timezone <zone>] [--param k=v...] [--json]` needs `reports.edit_templates`.
  - `report schedules change <schedule-id> [the same timing and format flags] [--enable | --disable] [--json]` needs `reports.edit_templates`.
  - `report schedules remove <schedule-id> --force` needs `reports.edit_templates` and is marked destructive.
  - `report schedules run <schedule-id> [--json]` needs `reports.edit_templates`. It calls `runNow(..., { wait: true })` and prints that record's status, rows and period.

- [ ] **Step 1: Write the failing tests.** Mock the context the way `query-dataset.test.ts` does.
  - `add_defaults_the_zone_to_the_machine_zone_and_hour_6`.
  - `add_with_hour_25_exits_1_and_writes_nothing`.
  - `add_for_an_unknown_report_exits_1_with_not_found`.
  - `remove_without_force_exits_1`.
  - `list_json_prints_one_array_with_runHour_and_timeZone`.
  - `run_prints_its_own_record_and_exits_1_when_that_run_failed`.
  - `run_json_prints_exactly_one_object`.
  - `each_mutation_audits_through_cliActor`.
  - `a_served_caller_without_reports_edit_templates_is_refused`.
  - Also extend the command-meta test for the five keys.
- [ ] **Step 2: Run them.** `pnpm --filter @openldr/cli exec vitest run src/report-schedules.test.ts src/command-meta.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The default zone is `Intl.DateTimeFormat().resolvedOptions().timeZone`.
  - A failure prints `report schedules <verb> failed: <message>` and exits 1.
  - Under `--json`, a failure prints `{ "error": "..." }`, as exactly one JSON value.
- [ ] **Step 4: Run the tests.** Same command, then `pnpm --filter @openldr/cli exec tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(cli): openldr report schedules list, add, change, remove, run`

### Task 6: Studio form and list

**Files:**
- Modify: `apps/studio/src/reports/ScheduleDialog.tsx`, `apps/studio/src/reports/ReportSchedulesDrawer.tsx`, the schedule api types, the run history status labels, and `apps/studio/src/i18n/{en,fr,pt}.ts`
- Test: `ScheduleDialog.test.tsx`, `ReportSchedulesDrawer.test.tsx`

- [ ] **Step 1: Write the failing tests.**
  - `new_schedule_defaults_to_the_browser_zone_and_hour_06`.
  - `saving_sends_runHour_and_timeZone`.
  - `editing_shows_the_stored_hour_and_zone`.
  - `zone_list_filters_as_you_type`.
  - `list_shows_the_real_next_time_in_the_schedule_zone_and_the_viewer_time`. The fixture is a Lord Howe schedule whose next run is `2026-10-03T15:30Z`. It shows `02:30 Australia/Lord_Howe`. Set the viewer's zone in the test.
  - `a_running_run_shows_a_running_label`.
- [ ] **Step 2: Run them.** `cd apps/studio && pnpm exec vitest run src/reports`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Hour** is a shadcn `Select` showing `00:00` to `23:00`.
  - **Timezone** is the existing `Combobox` (`components/ui/combobox.tsx`). Its options come from `Intl.supportedValuesOf('timeZone')`, plus `UTC` when that list leaves it out.
  - Both fields go in the grid, label left and input right.
  - Next and Last show the stored instant in the schedule's zone, then `(<time> your time)` when the viewer's zone differs.
  - Add i18n keys in en, fr and pt.
  - The dialog stays a Dialog. The spec leaves that out of scope.
- [ ] **Step 4: Run the tests.** Same command, then `pnpm --filter @openldr/studio exec tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(studio): schedule hour and timezone in the form and list`

### Task 7: Guides, a live check, and the phone view

**Files:**
- Modify:
  - `apps/studio/src/docs/0.1.8/{en,fr,pt}/reports.md`: the "Understand schedule time and date windows" section, and the "06:00 UTC" statement near line 413.
  - `apps/web/src/docs/**/cli.md` in en, fr and pt.

- [ ] **Step 1: Write the guides.**
  - The Reports guide says the following:
    - each schedule runs at its own hour in its own zone;
    - a new schedule starts with your browser's zone;
    - the first run is in the next period;
    - the dates follow the zone and the planned time, not the time the run actually happened;
    - a summer-time change runs once, sometimes half an hour later;
    - old schedules keep 06:00 UTC.
  - The web CLI guide lists the five commands with one example each.
- [ ] **Step 2: Live check on a branch install.**
  - Say first that this needs its own install, with its own databases and ports, because the dev stack runs main.
  - Then check the following:
    1. Add a daily schedule at 07:00 `Africa/Dar_es_Salaam` through the CLI. Confirm that `next_due_at` is 04:00 UTC tomorrow.
    2. Change it to hour 8 in the CLI. Confirm that `next_due_at` moved, and that two due events are queued.
    3. On that install's database only, set `next_due_at` and both events' available time to now. Confirm that exactly one `report_schedule_runs` row appears, with `due_at` set, and that `from` and `to` are the day before.
    4. Run `report schedules run`, and confirm that it prints its own record.
    5. Check the Studio form and list on desktop and at 375 px, with screenshots.
- [ ] **Step 3: Full gate.** `pnpm turbo run test --force --concurrency=2 --continue` and `pnpm turbo run typecheck --force --concurrency=2`. Expected: green, or only the known load timeouts, each passing when rerun alone.
- [ ] **Step 4: Commit.** `docs: schedule hour and timezone, and the report schedules commands`
- [ ] **After the merge to main (with the operator's OK):** run `pnpm make:changelog` and commit `apps/web/src/landing/changelog.json`.

## Seen, not in scope

- `ScheduleDialog.tsx` is a Dialog. AGENTS.md section 5 asks for a Sheet.
- The schedule routes write no audit rows today. The shared service adds them for both the routes and the CLI, because they share one code path.
- Each restart adds one harmless due event per schedule to the outbox. Only one of them can claim an occurrence.
