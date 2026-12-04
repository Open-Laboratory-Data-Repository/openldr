# Report schedules at a chosen hour and timezone

Date: 2026-12-04. Status: draft for the operator's approval.

## Why

Every report schedule runs at 06:00 UTC, which is 09:00 in Tanzania and 08:00 in Mozambique and
Zambia. A user cannot choose the hour (`packages/reporting/src/schedule-period.ts:6`, and the guide
says so at `apps/studio/src/docs/0.1.8/en/reports.md:413`). A lab that wants its Monday report
before the 07:30 meeting cannot have it. Goal audit G16.

## Goal

Each schedule has its own hour and timezone, chosen when the schedule is made or changed.

Not in scope: minutes (a schedule runs on the hour), more than one run a day, and changing the
frequencies (daily, weekly, monthly, quarterly).

## Decisions

Operator's decision:

1. **Hour and timezone per schedule**, not one timezone for the whole install.

Claude's calls, open to change:

2. **The report's dates follow the schedule's timezone.** The scheduler sends the report only a
   `from` and `to` date (`packages/bootstrap/src/report-scheduler.ts:34`); each query decides its own
   cut-off from those dates. So the change is which dates are sent: "yesterday", "last week" and the
   rest are worked out from the run's local date in the schedule's zone, and sent as those local
   dates. Today that never goes wrong, because 06:00 UTC is already the next day in East Africa. With
   a chosen hour it would: a run at 01:00 in Dar es Salaam is 22:00 UTC the evening before, and UTC
   "yesterday" would be a day too early. `period_start` and `period_end` keep holding the dates sent.
   The builder must not turn local-midnight instants back into UTC dates, which gives the day before
   for East Africa.
3. **Existing schedules do not change.** They get hour 6 and timezone UTC, so they run exactly as
   before until someone edits them.
4. **A new schedule starts with the browser's timezone and hour 6.** The user can change both.
5. **Timezones are named zones** such as `Africa/Maputo`, picked from a searchable list, not UTC
   offsets, so summer time is handled where a zone has it.
6. **A missing or repeated hour** (a summer-time change) runs once, at the first valid time after
   the chosen hour.
7. **Next and Last** still show in the viewer's browser timezone, and also show the schedule's own
   zone, so "08:00 Africa/Dar_es_Salaam (09:00 your time)" is clear.
8. **The weekday and month day follow the zone too.** "Monday at 07:00 Africa/Maputo" means Monday
   in Maputo.
9. **An edit must not make a schedule run twice.** Today, changing a schedule's timing queues a new
   due event and leaves the old one (`apps/server/src/reports-routes.ts:162`); `runDue` does not check
   an event against `next_due_at` (`report-scheduler.ts:45`), and each run queues the next. So after
   one edit a schedule runs twice per period for good. The bug exists today for frequency changes,
   but the new hour field would make it happen to anyone who changes the hour, so this piece fixes
   it: a due event whose time no longer matches the schedule's `next_due_at` is skipped.

## How it fits the code

- `report_schedules` (migration 026) gets `run_hour smallint not null default 6` and
  `timezone text not null default 'UTC'` in a new migration. Check open branches for the number.
- `nextRunAt` and `periodFor` (`packages/reporting/src/schedule-period.ts`) take the hour and zone.
  Their callers are `apps/server/src/reports-routes.ts:137` and `:156`, and
  `packages/bootstrap/src/report-scheduler.ts:50` and `:108`.
- Studio: the schedule form (`apps/studio/src/reports/ScheduleDialog.tsx`) gets **Hour** and
  **Timezone** fields, label left and input right; the schedules list shows them.
- The schedule logic sits inside the route handlers today (`apps/server/src/reports-routes.ts:131-177`). It moves into `@openldr/bootstrap` first, so the routes and the CLI call the same code.
- CLI (AGENTS.md section 6): the CLI has **no report schedule commands today**. Adding the hour
  needs a way to set it from a headless lab, so this adds `openldr report schedules` to list, add,
  change, remove and run a schedule, through the same shared code as the routes, audited with
  `cliActor()`. This is the largest part of the work.
- Docs: the "Understand schedule time and date windows" section in the Reports guide, en, fr, pt.
- Phone: the form at 375 px.
- Changelog after merge.

## Checks

- Unit tests for `nextRunAt` and `periodFor` across zones, including a summer-time change
  (Europe/Lisbon) and a zone with none (Africa/Maputo).
- Route tests pin the new fields and refuse an unknown zone or an hour outside 0 to 23.
- A scheduler test that an old schedule still runs at 06:00 UTC.
- A browser check of the form and list, and the 375 px view.

## CLI commands in the same piece

The CLI has no schedule commands at all. AGENTS.md section 6 says a feature like this must also be
a CLI command. The operator decided on 2026-12-04 to build the five schedule commands (list, add,
change, remove, run) in the same piece as the hour and timezone.

## Seen, not in scope

`ScheduleDialog.tsx` is a Dialog, and AGENTS.md section 5 asks for a Sheet. Listed, not changed.

## Left to the builder

The zone list's source (`Intl.supportedValuesOf('timeZone')` or a shipped list), the field layout,
and the migration's number.
