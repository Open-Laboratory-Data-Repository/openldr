# openldr backup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `openldr backup now | list | schedule | export`, a nightly backup run by the api, Settings >
Backups in Studio, and `install.sh --restore` / `install.ps1 -Restore`.

**Architecture:** One backup service in `@openldr/bootstrap` runs inside the api process. It dumps the
databases with `pg_dump` (PostgreSQL 16 client added to the api image), copies the bucket with the
existing `createS3CopySide` (`packages/adapter-s3-bucket/src/copy.ts`), and copies the read-only
mounted `.env` and `config/trust` into a dated folder in the api's own `backups` volume. The CLI
commands are `app` kind (`packages/cli/src/command-meta.ts`), so they run in the api after sign-in,
as the api's user; `export` streams a tar back through the existing served-output path. A one-minute
tick in the api runs the nightly schedule.

**Tech Stack:** TypeScript, Fastify, Kysely, commander, vitest, React + shadcn, node:child_process,
a tar library chosen in Task 2 step 1.

**Spec:** `docs/superpowers/specs/2026-12-11-openldr-backup-design.md`

## Global Constraints

- Backups live in the Docker volume `backups`, mounted into the api at `/var/lib/openldr-backups`.
- Folder name `YYYY-MM-DD-HHMMSS` in UTC; folder 0700, files 0600.
- Contents: `globals.sql`, `<db>.dump` (`pg_dump -Fc`) for each of `openldr`, `openldr_target`,
  `keycloak` that exists, `databases.txt`, `storage/<key>`, `storage.txt` (key, size, sha256 per line,
  tab-separated), `install/.env`, `install/config/trust/`, `version.txt`, `run.json`, `COMPLETE` last.
- `openldr` and `openldr_target` must exist; `keycloak` must exist when `.env`'s `COMPOSE_PROFILES`
  contains `keycloak`. A missing one fails the run.
- `.env` mounted read-only at `/etc/openldr/install.env`. A run fails if its `SECRETS_ENCRYPTION_KEY`
  differs from `process.env.SECRETS_ENCRYPTION_KEY`, with "the mounted .env does not match the running
  install; restart OpenLDR and try again".
- Schedule in `app_settings` key `backup.schedule`, JSON `{ "enabled": boolean, "time": "HH:MM",
  "keepDays": number }`. Default `{ enabled: false, time: "02:00", keepDays: 14 }`. keepDays 1 to 365.
- Keep days: delete dated folders older than keepDays, never the newest complete one, never a folder
  whose name is not a backup date.
- One run at a time: a `pg_advisory_lock` with its own key (grep `advisory` for the keys taken).
  Second run refused: "a backup is already running".
- Refuse when `TARGET_STORE_ADAPTER` is not `pg`, or `TARGET_DATABASE_URL`'s host and port differ
  from `INTERNAL_DATABASE_URL`'s: "backups cover the bundled PostgreSQL only; back up this warehouse
  with its own tools".
- Capability `backups.manage` (group `settings`), lab_admin only. No migration: `seedSystemRoles()`
  grants a new catalog key to lab_admin (`067_capability_introductions.ts` comment).
- Audit actions `backup.run`, `backup.schedule.change`, `backup.export`. Actor: `cliActor()` from the
  CLI, the signed-in user from Studio, `system` for a scheduled run.
- Studio follows AGENTS.md section 5. Docs in en, fr, pt. No em dashes. Changelog after merge.
- Gate: `--concurrency=2`, typecheck forced.

## Review Focus

1. A run that fails part way (dump error, bucket read error, disk full) leaves a folder with no
   `COMPLETE`, records the error in `run.json`, and is never counted as the newest complete backup.
   Test in Task 2.
2. Pruning when every complete backup is older than keepDays keeps the newest one. Test in Task 2.
3. Two schedule ticks in the same minute, or a restart after a run, start at most one backup per
   local day. Test in Task 4.
4. The lab time zone is unset: the schedule time is read in UTC, and Studio and `schedule` say so.
   Tests in Tasks 4, 5 and 6.
5. `export` or download of a folder without `COMPLETE`, or a name that is not a backup date (`../x`),
   is refused before anything is read. Tests in Tasks 2 and 3.

---

### Task 1: Capability, api image and compose

**Files:**
- Modify: `packages/rbac/src/catalog.ts` (add `backups.manage` after `settings.danger_zone`); the
  lab_admin preset in `packages/rbac/src/presets.ts` only if it is not the whole catalog; any catalog
  count test that changes.
- Modify: `apps/server/Dockerfile` runtime stage: install `postgresql-client-16` from
  `apt.postgresql.org` (bookworm-pgdg); `RUN mkdir -p /var/lib/openldr-backups && chown 10001:10001
  /var/lib/openldr-backups`, so a new named volume takes that owner.
- Modify: `deploy/install/docker-compose.yml` api service: `- backups:/var/lib/openldr-backups` and
  `- ./.env:/etc/openldr/install.env:ro`, each with a comment saying why (the second names the
  operator's 2026-12-11 exception); `backups:` under top-level `volumes:`.
- Modify: `deploy/install/docker-compose.updater.yml:6-8` comment: the api gets `.env` read-only for
  backups and nothing else of the install folder.

- [ ] Step 1: Add the key. Run `pnpm --filter @openldr/rbac test`. Expected: PASS.
- [ ] Step 2: Dockerfile and compose. `docker build -f apps/server/Dockerfile -t openldr-api:backup-test .`;
  `docker run --rm --entrypoint pg_dump openldr-api:backup-test --version`. Expected: `pg_dump (PostgreSQL) 16.`;
  `docker run --rm --entrypoint stat openldr-api:backup-test -c %u /var/lib/openldr-backups`. Expected: `10001`.
- [ ] Step 3: `docker compose -f deploy/install/docker-compose.yml --env-file <sample .env> config -q`. Expected: exit 0.
- [ ] Step 4: Commit `feat(backup): backups.manage, pg_dump 16 in the api image, backups volume and .env mount`.

### Task 2: Backup service

**Files:**
- Create: `packages/bootstrap/src/backups.ts`, `backups.test.ts`, `backup-io.ts`, `backup-io.test.ts`
- Modify: `packages/bootstrap/src/index.ts`: export; `backups: BackupService` on AppContext, built in
  `createAppContext`; when `/var/lib/openldr-backups` does not exist, every call throws
  `BackupUnavailableError` "backups need a server install".

**Interfaces (Produces):**
```ts
export interface BackupSchedule { enabled: boolean; time: string; keepDays: number }
export interface BackupEntry { name: string; startedAt: string; sizeBytes: number; complete: boolean;
  startedBy: string; error: string | null; databases: string[]; objects: number }
export interface BackupService {
  run(actor: string): Promise<BackupEntry>;      // BackupBusyError, BackupRefusedError
  list(): Promise<BackupEntry[]>;                // newest first, read from each folder's run.json
  getSchedule(): Promise<BackupSchedule>;
  setSchedule(s: BackupSchedule, actor: string): Promise<BackupSchedule>; // BackupRuleError
  open(name: string, actor: string): Promise<Readable>; // tar of one complete backup; BackupNotFoundError
}
export interface BackupIo {
  listDatabases(): Promise<string[]>;
  dumpGlobals(to: string): Promise<void>;
  dumpDatabase(name: string, to: string): Promise<void>;
  copyBucket(toDir: string): AsyncIterable<{ key: string; size: number; sha256: string }>;
  readMountedEnv(): Promise<string>;   // /etc/openldr/install.env
  copyTrust(toDir: string): Promise<void>; // /etc/openldr/trust
  version(): string;
}
export function createBackupService(deps: { root: string; io: BackupIo; settings: AppSettingStore;
  audit: AuditPort; lock: <T>(fn: () => Promise<T>) => Promise<T>; runningKey: string | undefined;
  cfg: Pick<Config, 'TARGET_STORE_ADAPTER' | 'TARGET_DATABASE_URL' | 'INTERNAL_DATABASE_URL'>;
  now?: () => Date; logger: Logger }): BackupService;
export function createBackupIo(cfg: Config): BackupIo;
```

- [ ] Step 1: Tar library: `pnpm why tar-stream tar` at the root. Use one a workspace package already
  depends on, else add `tar-stream` to `@openldr/bootstrap`. Say which in the commit message.
- [ ] Step 2: Failing tests in `backups.test.ts`, temp `root`, fake `BackupIo`:
  - `a run writes every part, COMPLETE last, and list shows it complete` (file names; `databases.txt`
    lines `openldr`, `openldr_target`; modes 0700 and 0600).
  - `a missing openldr_target fails the run, leaves no COMPLETE, and run.json holds the error`.
  - `keycloak is required when COMPOSE_PROFILES names it`.
  - `a mounted .env with a different SECRETS_ENCRYPTION_KEY fails with the restart message`.
  - `a second run while the lock is held is refused with "a backup is already running"`.
  - `a bucket read error mid-copy leaves no COMPLETE` (Review Focus 1).
  - `pruning keeps the newest complete backup when all are older than keepDays` (Review Focus 2).
  - `pruning leaves a folder whose name is not a backup date alone`.
  - `setSchedule refuses keepDays 0 and 366 and time 25:00, and audits backup.schedule.change`.
  - `open refuses ../x and an incomplete backup before reading anything` (Review Focus 5).
  - `a warehouse that is not the bundled PostgreSQL is refused with the spec's message`.
- [ ] Step 3: `pnpm --filter @openldr/bootstrap exec vitest run src/backups.test.ts`. Expected: FAIL, module not found.
- [ ] Step 4: Implement `createBackupService`; run again. Expected: PASS.
- [ ] Step 5: `backup-io.test.ts`: `dumpDatabase runs pg_dump -Fc against the internal URL's host and
  port with the database name, the password only in PGPASSWORD` (inject `execFile`);
  `copyBucket streams each object and reports its sha256` (fake CopySide). See FAIL, implement, see PASS.
- [ ] Step 6: `pnpm --filter @openldr/bootstrap test` and `pnpm --filter @openldr/bootstrap typecheck`. Expected: PASS.
- [ ] Step 7: Commit `feat(backup): backup service in bootstrap`.

### Task 3: Routes

**Files:**
- Create: `apps/server/src/backups-routes.ts`, `backups-routes.test.ts`
- Modify: `apps/server/src/app.ts` (register beside `registerNetworkRoutes`, line ~218)

All with `preHandler: requireCapability('backups.manage')`:
- `GET /api/backups` -> `BackupEntry[]`
- `POST /api/backups` -> 201 `BackupEntry`; 409 `{ error }` when busy; 400 `{ error }` when refused
- `GET /api/backups/schedule` -> `BackupSchedule & { timezone: string | null }`
- `PUT /api/backups/schedule` -> `BackupSchedule`; 400 on a rule error
- `GET /api/backups/:name/download` -> `application/x-tar`, `content-disposition: attachment;
  filename="openldr-backup-<name>.tar"`; 404 when not found

- [ ] Step 1: Failing tests: each wire shape; 403 without `backups.manage`; 409 body; download headers;
  `../x` gives 404 (Review Focus 5). `pnpm --filter @openldr/server exec vitest run src/backups-routes.test.ts`. Expected: FAIL.
- [ ] Step 2: Implement; every `reply.send` returned. Run the file, then `pnpm --filter @openldr/server lint`. Expected: PASS.
- [ ] Step 3: Commit `feat(backup): backup routes`.

### Task 4: Nightly schedule

**Files:**
- Create: `packages/bootstrap/src/backup-schedule.ts`, `backup-schedule.test.ts`
- Modify: `apps/server/src/start.ts` (start beside `startUpdateWatch`, stop on close)

**Interfaces (Produces):**
```ts
export function isBackupDue(s: BackupSchedule, now: Date, timezone: string | undefined,
  lastStartedAt: Date | null): boolean;
export function watchBackups(o: { service: BackupService; timezone: () => Promise<string | undefined>;
  now?: () => Date; intervalMs?: number; logger: Logger }): () => Promise<void>;
export function startBackupWatch(ctx: AppContext): () => Promise<void>;
```
Copy `watchUpdates` in `finish-update.ts:173` (tick at once, every minute, never two at a time, stop
waits). Due when enabled, the local time (lab zone from `lab-identity.ts`, UTC when unset) has
reached `time`, and no backup, complete or failed, started on that local date. Actor `system`.

- [ ] Step 1: Failing tests: `due at 02:00 in Africa/Dar_es_Salaam, not at 01:59`; `not due again the
  same local day after a failed run`; `two ticks in the same minute start one run` (Review Focus 3);
  `an unset zone reads the time in UTC` (Review Focus 4); `disabled is never due`.
- [ ] Step 2: See FAIL, implement, see PASS. Commit `feat(backup): nightly schedule in the api`.

### Task 5: CLI

**Files:**
- Create: `packages/cli/src/backup.ts`, `backup.test.ts`
- Modify: `packages/cli/src/command-meta.ts` (four `app` entries, capability `backups.manage`,
  `destructive: false`; `backup export` marks `--out` as `output-file`), `packages/cli/src/program.ts`
  (`backup now`, `backup list [--json]`, `backup schedule [--on|--off] [--time HH:MM] [--keep-days N]
  [--json]`, `backup export <name> --out <file>`), and `command-meta.test.ts` if it lists commands.

Copy the open-app-and-fail shape of `packages/cli/src/report-schedules.ts`. Output:
- `now`: `backup <name> complete, <size>`; on failure `backup failed: <error>`, exit 1.
- `list`: columns `NAME  SIZE  STATUS  STARTED BY`; status `complete` or `failed: <error>`.
- `schedule`: `on at 02:00 (Africa/Dar_es_Salaam), keep 14 days`, or `off`; with no zone
  `(UTC, no lab time zone set)` (Review Focus 4).
- `export`: `wrote <out> (<size>). It holds the install's keys: keep it private.`

- [ ] Step 1: Failing tests for each output, the `--json` shapes, and `--on --off` together refused.
  `pnpm --filter @openldr/cli exec vitest run src/backup.test.ts src/command-meta.test.ts`. Expected: FAIL.
- [ ] Step 2: Implement; run again. Expected: PASS. Commit `feat(backup): openldr backup commands`.

### Task 6: Studio Settings > Backups

**Files:**
- Create: `apps/studio/src/pages/settings/Backups.tsx`, `Backups.test.tsx`, `BackupScheduleSheet.tsx`,
  `BackupScheduleSheet.test.tsx`
- Modify: `apps/studio/src/api.ts` (five functions), `apps/studio/src/App.tsx` (`<Route path="backups">`
  in `RequireCapability cap="backups.manage"`), `apps/studio/src/pages/settings/settingsNav.ts`, and the
  en, fr, pt i18n files (`settings.backups.*`).

Copy `pages/settings/Connectors.tsx` and `forms-builder/FieldEditorSheet.tsx`.

- [ ] Step 1: Failing tests: rows show size and status; `StripedEmpty` with none; `LoadingState`
  while loading, no stripes; `TablePagination` present; page dots Back up now posts and toasts; row
  dots Download points at `/api/backups/<name>/download`; sheet fields label-left and Save in its dots
  menu; no lab zone shows the UTC note (Review Focus 4); the page says a backup holds the install's
  keys; every new key exists in fr and pt.
  `pnpm --filter @openldr/studio exec vitest run src/pages/settings/Backups.test.tsx src/pages/settings/BackupScheduleSheet.test.tsx`. Expected: FAIL.
- [ ] Step 2: Implement; run again. Expected: PASS.
- [ ] Step 3: Phone check at 375x812 in the preview: no sideways scroll on the page or in the sheet.
  Screenshots to the operator's Artifact page. Say only a real phone confirms bottom-edge UI.
- [ ] Step 4: Commit `feat(backup): Settings > Backups in Studio`.

### Task 7: Restore through the installer

**Files:**
- Create: `apps/server/src/restore-objects.ts` (built into the api image as
  `/app/restore/restore-objects.js`; add the build and COPY to the Dockerfile) and its test.
  It reads `/restore/storage.txt` and writes each file under `/restore/storage` into the bucket with
  `createS3CopySide(...).write`, checking sha256 first; exit 1 at the first mismatch.
- Modify: `install/install.sh` (`--restore <tar>`), `install/install.ps1` (`-Restore <tar>`).

Installer steps, in this order:
1. Refuse a tar without `COMPLETE`, or a `--dir` that is not empty.
2. Install the release in `version.txt` as usual, but write the backup's `.env` instead of a new one,
   and put `config/trust` back.
3. `docker compose up -d postgres`, wait healthy, `psql -f globals.sql`, `pg_restore -d <db>` for each
   line of `databases.txt`. Any error stops.
4. `docker compose up -d storage`; `docker compose run --rm --no-deps -v <extracted>:/restore:ro api
   node /app/restore/restore-objects.js`.
5. `docker compose up -d`; print the address.

- [ ] Step 1: Failing test for `restore-objects` (fake CopySide; a sha mismatch exits 1 and writes
  nothing after it). See FAIL, implement, see PASS.
- [ ] Step 2: Installer changes. `sh -n install/install.sh`; the PowerShell parse check the way
  `packages/release/src/shell.test.ts` does it. Expected: no errors.
- [ ] Step 3: Commit `feat(backup): install.sh --restore and install.ps1 -Restore`.

### Task 8: Docs

**Files:**
- Create: `apps/studio/src/docs/0.1.8/{en,fr,pt}/backups.md` per `HOW-TO-TEMPLATE.md`; register in
  `apps/studio/src/docs/registry.ts` (capability `backups.manage`, related `settings`, `upgrading`);
  update the slug lists in `registry.test.ts` and `access.test.ts`.
- Modify: `apps/web/src/docs/0.1.8/{en,fr,pt}/backup.md`: lead with `openldr backup schedule --on`,
  `export`, `install.sh --restore` and the drill; move the scripts under "Installs older than <release>".

- [ ] Step 1: Write the six pages. `pnpm --filter @openldr/studio exec vitest run src/docs` and the web
  docs tests. Expected: PASS.
- [ ] Step 2: `grep -l '—'` over the new and changed pages. Expected: none.
- [ ] Step 3: Commit `docs(backup): backups guide and nightly backup page in en, fr and pt`.

### Task 9: Gate and live proof

- [ ] Step 1: `pnpm turbo run test --force --concurrency=2 --continue` and `pnpm turbo run typecheck
  --force --concurrency=2`. Expected: all green. Grep `out of memory` and `Test timed out` before
  reading a failure as real.
- [ ] Step 2: Live proof needs images with this code. Ask the operator before publishing a release
  candidate. With it: a throwaway install with demo data and a known file, under its own `--dir` and
  ports; `openldr backup now`; `openldr backup export <name> --out data/b.tar`; `install.sh --restore
  data/b.tar --dir <second>` on other ports; compare row counts of key tables, open the known file,
  check a stored secret decrypts; then the failure paths in the spec's Proof section. HONEST NON-PROOF
  for anything not run.
- [ ] Step 3: Codex review over the relay. Merge only on the operator's yes. `pnpm make:changelog`
  after the merge.
