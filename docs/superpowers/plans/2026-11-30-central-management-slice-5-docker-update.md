# Central management slice 5: Docker self-update, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Docker install with self-update turned on applies an approved OpenLDR update by itself,
and rolls back when the new version does not start.

**Architecture:** The release publishes a signed `IMAGES` list: image digests, install files with
their hashes, and an optional `manual` marker. An `updater` container is added by an overlay that
`install.sh --self-update` turns on. It watches the slice 4 request file in a volume it shares with
the api. It verifies, dumps the bundled Postgres databases into a volume only it can write, swaps
the images and install files, waits for the new api's started file, and rolls back when that file
does not come. The api learns that the helper is there from a heartbeat file, and fails a revision
whose helper went quiet.

**Tech Stack:** TypeScript (Node 22), vitest, Docker Compose 2.20 or later, `pg_dump`/`pg_restore`,
POSIX sh for `install.sh`.

**Spec:** `docs/superpowers/specs/2026-11-30-central-management-slice-5-docker-update-design.md`
(on top of `docs/superpowers/specs/2026-11-30-central-management-design.md` and slice 4's plan
`docs/superpowers/plans/2026-11-30-central-management-slice-4-self-update.md`).

## Global Constraints

- The helper is off unless `install.sh --self-update` turns it on. `install.ps1` gets nothing: this
  slice is Linux hosts only.
- The api never gets the Docker socket, and never gets write access to the install folder or the
  helper's state volume.
- Every image the helper runs is pulled by the digest in the signed `IMAGES`. Every install file it
  writes matches the SHA-256 in `IMAGES`.
- The signature is Ed25519 with the slice 4 release keys (`RELEASE_PUBLIC_KEYS`), over the exact
  bytes of `IMAGES`, as base64 in `IMAGES.sig`.
- Free disk space before dumping: 1.2 times the total size of the databases dumped.
- Wait for the new api's started file: 600 s.
- The api fails an `updating` revision once `updater.json` is more than 10 minutes old.
- A Docker install counts as able to update itself only while `updater.json` is under 3 minutes old.
- Problem lines, exact copy:
  - no heartbeat: "Self-update is off on this server. Turn it on with install.sh --self-update, or
    update by hand as the upgrading guide says."
  - stale heartbeat: "The self-update helper on this server is not running."
  - helper quiet during an update: "The self-update helper stopped during the update. OpenLDR still
    runs the version it had."
- No em dashes in any new text. Docs in en, fr and pt. No Co-Authored-By trailers.
- Branch `feat/central-docker-update`, cut from main 2829c61ea. No migration in this slice.

## Review Focus

1. A request file the api wrote with a hostile `version` (path parts, a downgrade, a huge number):
   the helper must refuse it before any download, and write a failed result.
2. A release whose `IMAGES` lists an install file outside the allowed list (`../.env`,
   `/etc/passwd`): the helper must refuse the whole release, writing nothing.
3. A host restart in the middle of an update (helper and api both restart): the helper must find
   its own state for that attempt and either finish the wait or roll back, never start a second
   update.
4. The new api writes its started file, then crashes a minute later: this is a success by design
   (the started file is the contract). The docs must say what IT does then.
5. Two approvals in a row (the first finished, a second arrives): the helper's old backup goes, the
   new one is made, and the old attempt's started file does not count for the new one.

Each line has its test in the task that owns the code: 1 in Task 5, 2 in Task 1 and Task 5, 3 and 5
in Task 6, 4 in Task 9.

---

### Task 1: The signed `IMAGES` list

**Files:**
- Create: `packages/release/src/images-list.ts`, `packages/release/src/images-list.test.ts`
- Modify: `packages/release/src/index.ts`, `packages/release/package.json` (export `./images-list`),
  `packages/core/src/release-signature.ts` (add `IMAGES_NAME = 'IMAGES'`,
  `IMAGES_SIG_NAME = 'IMAGES.sig'`)

**Interfaces:**
- Produces:
  - `type ImagesList = { version: string; images: { name: string; digest: string }[]; files: { path: string; sha256: string }[]; manual: string | null }`
  - `INSTALL_FILES: readonly string[]`, the only paths a release may list: `docker-compose.yml`,
    `docker-compose.updater.yml`, `garage.toml`, `renew-cert.sh`, the Keycloak realm file and the
    `init-*.sql` files, each by the path `install.sh` writes it under (`install/install.sh:887-908`).
  - `imagesListText(list: ImagesList): string`, one line per entry:
    `version 0.1.16`, `image openldr-api sha256:<64 hex>`, `file docker-compose.yml <64 hex>`,
    `manual <reason>`, ending in a newline, entries sorted.
  - `parseImagesList(text: string): ImagesList`. Throws on an unknown line, an image name not in
    `IMAGE_NAMES`, a digest or hash that is not 64 hex, a file not in `INSTALL_FILES`, a missing
    `version`, or a `manual` reason over 500 characters.

- [ ] **Step 1: Write the failing tests** in `images-list.test.ts`:
  - text round-trips through `parseImagesList(imagesListText(x))` to `x`;
  - `parseImagesList` throws for `file ../.env <hash>`, `file /etc/passwd <hash>`,
    `image openldr-evil sha256:<hash>`, `image openldr-api sha256:abc`, and a list with no
    `version` line (Review Focus 2);
  - `manual` absent parses as `null`.
- [ ] **Step 2: Run** `pnpm --filter @openldr/release test -- images-list`. Expected: FAIL, module
  not found.
- [ ] **Step 3: Implement** both functions and the constants. Add `'openldr-updater'` to
  `IMAGE_NAMES` in `packages/release/src/registry.ts`, and fix the messages that say "five".
- [ ] **Step 4: Run** the same command and `pnpm --filter @openldr/release test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(release): a signed IMAGES list of image digests and install files`.

### Task 2: The release publishes `IMAGES`

**Files:**
- Modify: `scripts/release.ts` (after step 7), `scripts/build-and-push.sh`
  (`build_one openldr-updater apps/updater/Dockerfile .`),
  `packages/release/src/desktop-release.ts` (asset names), `RELEASE.md`
- Create: `packages/release/src/release-images.ts` and its test

**Interfaces:**
- Consumes: Task 1's `ImagesList`, `imagesListText`, `INSTALL_FILES`; slice 4's `signedSums`
  (`packages/release/src/release-key.ts`), which signs any bytes.
- Produces:
  - `digestFromInspect(json: string): string`, which reads the digest out of
    `docker buildx imagetools inspect <ref> --format '{{json .Manifest}}'`.
  - `releaseImagesList(version: string, digests: Record<string, string>, fileHashes: Record<string, string>, manual: string | null): ImagesList`,
    which throws when an image in `IMAGE_NAMES` has no digest.
  - `MANUAL_FILE = 'release-manual.txt'`: a file at the repo root. When present, its text is the
    `manual` reason for this release.
  - The GitHub release gets `IMAGES`, `IMAGES.sig` and each install file, uploaded with the
    desktop assets in step 10.

- [ ] **Step 1: Write the failing tests:** `digestFromInspect` on a captured inspect output;
  `releaseImagesList` throws naming the missing image; the asset names now include `IMAGES` and
  `IMAGES.sig`.
- [ ] **Step 2: Run** `pnpm --filter @openldr/release test`. Expected: FAIL.
- [ ] **Step 3: Implement.** In `scripts/release.ts`, after step 7: inspect each pushed image at
  the version tag, hash each `INSTALL_FILES` entry from the working tree, read `MANUAL_FILE`,
  write `IMAGES`, sign it into `IMAGES.sig`, and refuse before step 10 if either is missing.
  `RELEASE.md`: a section on `IMAGES`, the sixth image, and `release-manual.txt`.
- [ ] **Step 4: Run** the release package tests and
  `bash scripts/build-and-push.sh --dry-run --tag latest`. Expected: PASS, and the dry run names
  `openldr-updater`.
- [ ] **Step 5: Commit** `feat(release): publish and sign IMAGES after the images are pushed`.

### Task 3: The api knows whether the helper is there

**Files:**
- Modify: `packages/bootstrap/src/update-files.ts`, `packages/bootstrap/src/plan-difference.ts`
  (`updateSupport`), their tests

**Interfaces:**
- Produces:
  - `UPDATER_HEARTBEAT = 'updater.json'`;
    `writeUpdaterHeartbeat(dataDir: string, h: { version: string; at: string }): void` (mode 0644,
    so the api user can read a file the helper writes);
    `readUpdaterHeartbeat(dataDir: string): { version: string; at: string } | null`.
  - `updateSupport(cfg, now: Date = new Date()): string | null`. For `OPENLDR_INSTALL_KIND ===
    'server'`: null when `OPENLDR_DATA_DIR` is set and the heartbeat is under 3 minutes old;
    otherwise the "off" line (no file, or no data folder) or the "not running" line (old file),
    as in Global Constraints. Desktop and launcher behave as in slice 4.
  - `writeUpdateResult` and `writeStarted` keep 0600 when the api writes them. The helper's own
    writes go through Task 5's writer, which uses 0644.

- [ ] **Step 1: Write the failing tests:** `updateSupport` for server with no data folder, no
  heartbeat, a heartbeat 2 minutes old (null), and one 4 minutes old; heartbeat read rejects a
  version that is not X.Y.Z and an `at` that is not a date.
- [ ] **Step 2: Run** `pnpm --filter @openldr/bootstrap test -- update-files plan-difference`.
  Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(bootstrap): a Docker install can update itself while its helper beats`.

### Task 4: The api fails an update whose helper went quiet

**Files:**
- Modify: `packages/bootstrap/src/finish-update.ts`, `apps/server/src/start.ts`, their tests

**Interfaces:**
- Consumes: Task 3's `readUpdaterHeartbeat`.
- Produces: `failQuietUpdate(deps: FinishUpdateDeps, now: Date): Promise<'none' | 'failed'>`. For
  a server install with a revision `updating`: when the heartbeat is missing or more than
  10 minutes old, it ends the revision `failed` with an `openldr` step carrying the "stopped
  during the update" line, clears the request, and audits as `finishUpdate` does. Otherwise
  `'none'`. `start.ts` calls it after `finishUpdateAtStart(ctx, 'listening')` and every 60 s, for
  a `server` install only, with the timer cleared on close.

- [ ] **Step 1: Write the failing tests:** quiet for 11 minutes fails the revision with that line;
  9 minutes does nothing; a desktop install does nothing; a revision not `updating` does nothing;
  start.ts sets and clears the timer.
- [ ] **Step 2: Run** `pnpm --filter @openldr/bootstrap test -- finish-update` and
  `pnpm --filter @openldr/server test -- start`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(bootstrap): fail an update whose Docker helper stopped`.

### Task 5: Preparing a Docker update

**Files:**
- Create: `packages/self-update/src/docker/prepare-docker-update.ts` and its test
- Modify: `packages/self-update/src/prepare-update.ts` (export `download`),
  `packages/self-update/src/index.ts`

**Interfaces:**
- Consumes: Task 1's `parseImagesList`; slice 4's `download`, `verifyReleaseSums` (it verifies any
  bytes), `readUpdateRequest`.
- Produces:
  - `prepareDockerUpdate(input: { version: string; running: string; workDir: string; base?: string; keys?: readonly string[]; fetch?: typeof fetch }): Promise<{ list: ImagesList; filesDir: string }>`.
    It refuses a version that is not X.Y.Z or not newer than `running`, before any download
    (Review Focus 1). It downloads `IMAGES` and `IMAGES.sig` from `<base>/v<version>/`, verifies
    the signature, parses, refuses `manual` with its reason, checks `list.version === version`,
    then downloads each listed file into `filesDir` and checks its hash. Every refusal throws
    an `Error` whose message is the line the site sees.
  - `writeHelperResult(dataDir: string, r: UpdateResult): void` and
    `writeHelperHeartbeat(dataDir, h)`, writing 0644.

- [ ] **Step 1: Write the failing tests** against a local http server, as
  `prepare-update.test.ts` does: a good release; a wrong signature; a key not in the list; a
  changed install file; a `manual` release (message is the reason); a version `../0.1.16`, an
  older version, and the same version, each refused with no request made; `IMAGES` for 0.1.17 when
  0.1.16 was asked.
- [ ] **Step 2: Run** `pnpm --filter @openldr/self-update test -- prepare-docker`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(self-update): fetch and check a Docker release before anything stops`.

### Task 6: The update itself

**Files:**
- Create: `apps/updater/package.json`, `apps/updater/tsconfig.json`, `apps/updater/src/docker-update.ts`
  and its test

**Interfaces:**
- Consumes: Task 5's `prepareDockerUpdate`, `writeHelperResult`; slice 4's `readUpdateRequest`,
  `hasStarted`.
- Produces:
  - `interface DockerUpdateDeps { compose(args: string[]): Promise<string>; docker(args: string[]): Promise<string>; pg(args: string[]): Promise<string>; freeBytes(dir: string): number; dbSizes(): Promise<Record<string, number>>; readEnv(): string; writeEnv(text: string): void; installDir: string; stateDir: string; dataDir: string; now(): Date; sleep(ms: number): Promise<void>; prepare: typeof prepareDockerUpdate }`
  - `runDockerUpdate(deps: DockerUpdateDeps, running: string): Promise<'none' | 'applied' | 'rolled_back' | 'failed'>`,
    the spec's steps 2 to 8 in order. It reads the request; when there is none, or it is for
    `running`, it returns `'none'`. It keeps `stateDir/attempt.json` with the attempt id and the
    step reached. The databases it dumps are the internal, warehouse and Keycloak databases, from
    the `.env` URLs. It refuses with a failed result when any of them is not on the host
    `postgres`. The rollback waits 600 s for `started-<attempt>`.
  - `resumeDockerUpdate(deps, running)`: called at helper start. With `attempt.json` at "swapped"
    and no started file, it goes on waiting from the recorded start time, then rolls back.
    With "backed-up" or earlier, it puts the old files back and starts the old version
    (Review Focus 3).

- [ ] **Step 1: Write the failing tests** with fake deps that record every command:
  - a good update runs in order: prepare, pull by digest, tag, stop the app services, `pg_dump -Fc`
    for each database, `pg_restore --list` for each, write files and `.env`, `up -d --pull never`,
    and `applied` once the started file appears;
  - no started file within 600 s: services stopped, old files and `.env` back,
    `pg_restore --clean --if-exists` for each, old version started, `rolled_back` with the
    spec's reason;
  - a failed restore leaves the services stopped, with a result saying so;
  - free space under 1.2 times the database total: failed, nothing stopped;
  - a warehouse URL on another host: failed, nothing stopped;
  - a second approval removes the first backup, and the first attempt's started file does not
    count (Review Focus 5);
  - `resumeDockerUpdate` after a restart at "swapped" goes on waiting and does not pull again
    (Review Focus 3).
- [ ] **Step 2: Run** `pnpm --filter @openldr/updater test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(updater): run a Docker update and roll back when it does not start`.

### Task 7: The helper container and the overlay

**Files:**
- Create: `apps/updater/src/main.ts`, `apps/updater/Dockerfile`,
  `deploy/install/docker-compose.updater.yml`
- Modify: `deploy/install/docker-compose.yml` (image registry from
  `${OPENLDR_REGISTRY:-ghcr.io/open-laboratory-data-repository}`, so a live check can use a
  local registry)

**Interfaces:**
- Consumes: Task 6's `runDockerUpdate` and `resumeDockerUpdate`; Task 5's `writeHelperHeartbeat`.
- Produces:
  - `main.ts`: at start it runs `resumeDockerUpdate`. Then every 10 s it writes the heartbeat
    (at most once a minute) and runs `runDockerUpdate`. After `applied`, it updates itself last
    with a one-off container from the new `updater` image running
    `docker compose up -d --no-deps updater`.
  - The overlay adds `updater` (socket, install folder at `${OPENLDR_INSTALL_DIR}` on both sides,
    volumes `update` and `updater-state`, `restart: unless-stopped`). It mounts `update` on the
    api at `/var/lib/openldr/update` and sets `OPENLDR_DATA_DIR=/var/lib/openldr` there. The api
    gets nothing else.
  - The Dockerfile: Node 22 Alpine, `docker-cli`, `docker-cli-compose`, `postgresql16-client`
    matching the pinned server, and the built `main.js`.

- [ ] **Step 1: Write the failing tests:** a test that parses the overlay YAML and checks that the
  api has no socket, no install folder and no `updater-state` mount, and that `updater` has all
  three; the tick loop with fake timers writes the heartbeat once a minute.
- [ ] **Step 2: Run** `pnpm --filter @openldr/updater test`. Expected: FAIL.
- [ ] **Step 3: Implement**, then `docker build -f apps/updater/Dockerfile -t openldr-updater:dev .`.
- [ ] **Step 4: Run** the tests, and
  `docker run --rm openldr-updater:dev sh -c 'docker --version && docker compose version && pg_dump --version'`.
  Expected: PASS, and three versions printed, `pg_dump` 16.
- [ ] **Step 5: Commit** `feat(updater): the self-update helper container and its Compose overlay`.

### Task 8: `install.sh --self-update`

**Files:**
- Modify: `install/install.sh`, `packages/release/src/shell.test.ts`

**Interfaces:**
- Produces: `--self-update`, on a new install or with `--dir` on an existing install folder. It
  downloads `deploy/install/docker-compose.updater.yml`, writes `OPENLDR_INSTALL_DIR=<absolute dir>`
  and `COMPOSE_FILE=docker-compose.yml:docker-compose.updater.yml` into `.env` (every later
  `docker compose` in the folder, the wrapper's included, then sees the overlay), then pulls and
  starts. It refuses on a host that is not Linux: "Self-update for Docker runs on Linux hosts only
  in this release."

- [ ] **Step 1: Write the failing tests** in the existing fake-docker harness
  (`shell.test.ts`, "install.sh"): a new install with `--self-update` writes both `.env` lines and
  fetches the overlay; an existing folder keeps its other `.env` lines; a non-Linux `uname` is
  refused with that line.
- [ ] **Step 2: Run** `pnpm --filter @openldr/release test -- shell`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(install): turn on Docker self-update with --self-update`.

### Task 9: Docs

**Files:**
- Modify: in-app `apps/studio/src/docs/0.1.8/{en,fr,pt}/central-changes.md`; web
  `apps/web/src/docs/0.1.8/{en,fr,pt}/upgrading.md` and the install guide that lists the
  installer's options

- [ ] **Step 1: Write:**
  - In-app: on a Docker server the update runs the same way once IT turned self-update on. Name
    both problem lines and what each means. The wait is up to 10 minutes.
  - Web `upgrading.md` "Updates planned by central": how to turn self-update on, what the helper
    does (backup, swap, rollback), where the backups are (`updater-state`), Linux only, and that
    a release marked "update by hand" still needs this guide.
  - Review Focus 4: a new version that started and crashed later is not rolled back. Restore
    from the backup in `updater-state` by hand, as the guide's restore steps say.
  - The install guide: `--self-update`, and that it gives the helper root on the host.
- [ ] **Step 2: Run** `pnpm --filter @openldr/studio test -- docs` and
  `pnpm --filter @openldr/web test`. Expected: PASS. `grep -c "—"` on each changed file adds 0.
- [ ] **Step 3: Commit** `docs: Docker self-update, in en, fr and pt`.

### Task 10: Gate and live check

- [ ] **Step 1: Run the full gate:** `pnpm turbo run test --force --concurrency=2 --continue` and
  `pnpm turbo run typecheck --force --concurrency=2`. Expected: both exit 0.
- [ ] **Step 2: Ask the operator before the live check.** The setup: a local registry
  (`registry:2`) on a free port; 0.1.97 and 0.1.98 of all six images built from this branch and
  pushed there; `IMAGES` signed with the slice 4 throwaway key, served over http; an install made
  by `install.sh --self-update` in a scratch folder on free ports (never 3100 or 3443), with
  `OPENLDR_REGISTRY` pointing at the local registry; the branch central on 3300.
- [ ] **Step 3: Check:** a good update (`applied`, central sees 0.1.98); a 0.1.98 api built to
  fail at start (rolled back, databases restored, reason on site and central); a changed install
  file (refused, nothing stopped); a release marked manual (refused with its reason); the helper
  stopped mid-update (the api fails the revision after 10 minutes); the helper's own update.
- [ ] **Step 4: Tear down** by container name and port. Remove the scratch volumes and the
  registry.

---

## Changes after Codex's plan review (relay #755)

These override the tasks above where they differ.

### A. A refusal before anything stops reaches central while the api runs (Task 4)

`finishUpdate` reads `result.json` only at boot (`packages/bootstrap/src/finish-update.ts:49-50`).
With a healthy helper that refuses in preflight, the api never restarts, so the revision would stay
`updating`.

- Task 4 becomes `checkUpdateWhileRunning(deps, now)`, run under `deps.exclusive` (the apply lock)
  every 60 s on a server install. It first settles a `result.json` whose attempt matches the
  request (the same `failed` ending as boot), then the quiet-helper rule.
- The helper never acts twice on an attempt that has a result (Task 6 reads the result first).
- Tests: one download, one failure, the revision `failed` and its result queued for central,
  with no api restart. A second tick changes nothing.
- On a rollback the helper writes `result.json` before it starts the old api, so the old api's
  boot settles it.

### B. A bad request file (Review Focus 1)

`readUpdateRequest` turns a malformed file into `null` (`update-files.ts:121-122`), and a failure
result needs a valid version (`:143-144`). So the helper does not answer a bad request at all.

- Task 5 adds `readUpdateRequestFile(dataDir): { kind: 'absent' } | { kind: 'invalid' } | { kind: 'ok'; req: UpdateRequest }`.
  On `invalid` the helper makes no request and writes nothing.
- The api's 60 s check (A) treats `updating` with no valid request as the existing "The update did
  not start." failure, so the revision ends.
- Test with a real request file whose version has a ten-digit part, and one with `../0.1.16`:
  zero fetches, no result written, and the api check ends the revision.

### C. Compose runs only the application services (Tasks 6 and 7)

An unqualified `docker compose up` would recreate the `updater` whose tag just changed, in the
middle of its own run.

- Every stop and start names the services: `api studio web gateway` and `keycloak` when
  `COMPOSE_PROFILES` in `.env` has it. The project name and profiles come from `.env` in the
  install folder (`--project-directory "$OPENLDR_INSTALL_DIR"`), so the stack keeps its identity.
- The `updater` is left alone until the hand-off after `applied`.
- The heartbeat runs on its own timer, not inside the update tick. Ticks never overlap (one at a
  time). Test: a pull or dump that takes 11 minutes keeps the heartbeat current, and no second
  tick starts.
- A failed hand-off is recoverable: the old helper keeps running. At its next start or tick it
  sees its own version is older than `OPENLDR_VERSION` in `.env`, and tries the hand-off again.
  Test that.

### D. Checkpoints for a restart at any point (Review Focus 3)

`attempt.json` in `updater-state` is written, through a temporary file and a rename, at each of:
`prepared`, `stopping`, `stopped`, `dumped`, `files-written`, `started-new`, then on rollback
`rb-stopped`, `rb-files-restored`, `rb-db-restored`, `rb-started-old`, and finally `done`.

- `resumeDockerUpdate` checks first that the request still names this attempt and the revision is
  still `updating`, and stops if not. It never decides which version runs from the heartbeat age.
- Before `files-written` it puts the old state back and starts the old services. From
  `files-written` to `started-new` it keeps waiting out the 600 s from the recorded time. Each
  rollback step can run again safely.
- Test: stop after each checkpoint, resume twice, and check the end state each time.

### E. Restore into a clean database (Task 6)

`pg_restore --clean` leaves tables a new migration added.

- The rollback drops and recreates each database, then runs `pg_restore --exit-on-error`, and stops
  at the first error.
- The previous good backup stays until the new dump has passed `pg_restore --list`. An incomplete
  new dump never removes it.
- Live check (Task 10): a 0.1.98 migration that creates a table and changes an existing row. After
  the rollback the table is gone and the old row is back.

### F. A complete manifest, and where each file goes (Tasks 1, 2, 5)

- `parseImagesList` requires each name in `IMAGE_NAMES` once, each install file once, and one
  `version` line. Tests for a missing and a duplicate entry. A signed list with a path outside the
  allowed set is refused through `prepareDockerUpdate` too.
- `INSTALL_FILES` becomes a table of repo source, release asset name and installed path, from
  `install/install.sh:887-898`:

  | Repo source | Asset | Installed path | Mode |
  |---|---|---|---|
  | `deploy/install/docker-compose.yml` | `docker-compose.yml` | `docker-compose.yml` | 0644 |
  | `deploy/install/docker-compose.updater.yml` | `docker-compose.updater.yml` | `docker-compose.updater.yml` | 0644 |
  | `infra/keycloak/openldr-realm.json` | `openldr-realm.json` | `config/keycloak/openldr-realm.json` | 0644 |
  | `scripts/init-target-db.sql` | `init-target-db.sql` | `config/init-target-db.sql` | 0644 |
  | `scripts/init-keycloak-db.sql` | `init-keycloak-db.sql` | `config/init-keycloak-db.sql` | 0644 |
  | `deploy/install/garage.toml` | `garage.toml` | `config/garage.toml` | 0644 |
  | `deploy/install/renew-cert.sh` | `renew-cert.sh` | `renew-cert.sh` | 0755 |

  The manifest lists the asset name. The helper maps it to the installed path from this table and
  never takes a path from the manifest. The mssql and mysql overlays are not in it: a site that
  uses them is refused as in the design (warehouse not on the bundled Postgres).
- Test from publication to install: the release writes these assets, the helper writes them to
  their paths with their modes, and `COMPOSE_FILE` in `.env` (with any other overlay already
  there) is kept.

### G. The shared volume on a fresh install (Task 7)

A 0644 file does not let the api remove it. The folder's owner decides that.

- At start, the helper (root) makes `update` owned by uid 10001 with mode 0770, and gives each
  file it writes to uid 10001.
- Task 7 adds a check with real containers: on an empty volume, the api image running as 10001
  creates `request.json` and `started-<attempt>`, and removes a result the helper wrote.
- The first update on an empty volume is part of the Task 10 live check.

### D2. Resume follows the helper's own checkpoint (relay #757, replaces D's resume rules)

`finishUpdate` writes the started marker after listen and clears `request.json` once the plan is
settled (`finish-update.ts:55-58`, `:72`, `:104`). So after a restart the request may rightly be
gone. The helper's `attempt.json` and the matching `started-<attempt>` file decide, never the
request and never the heartbeat age. The helper does not read the database.

- **A new attempt starts only** when `request.json` is valid, names an attempt other than the one
  in `attempt.json` (or `attempt.json` is `done`), and has no result. Nothing else ever starts a
  swap.
- **Resume by checkpoint:**
  - `prepared`, `stopping`, `stopped`, `dumped`: put the old install files and `.env` back (the
    same bytes, so a second run changes nothing), start the old services, write a failed result,
    then `done`.
  - `files-written`: the new services may or may not have been started. Start them now
    (`up -d` is safe to repeat), record `started-new` with this time, then wait 600 s from it.
    Never wait for a process that was not launched.
  - `started-new`: when `started-<attempt>` exists, finish: remove the older backup, mark `done`,
    then the hand-off. Otherwise wait out the 600 s from the recorded time, then roll back.
  - `rb-*`: go on from the next rollback step. Each step can run again.
  - `rb-started-old`: when the result is written and the old api answers its health check, mark
    `done`.
- **Each step writes its checkpoint after the step.** A restart between a step and its checkpoint
  repeats the step, so every step must be safe to repeat. Tests: stop after each step and before
  its checkpoint, resume twice, and check the end state, including after `files-written` before
  any `up`, after a success whose request the api already cleared, and after the old api already
  settled a rollback result.

### D3. Two corrections to D2 (relay #759)

- **A new attempt starts only** when there is no active checkpoint (no `attempt.json`, or one at
  `done`) **and** the request's attempt id is not one the helper already finished. The helper keeps
  the ids of finished attempts in `updater-state/finished.json`. Tests: a request repeating a
  finished id is refused, and a request with a new id while another attempt is active waits until
  that one is `done`.
- **The rollback's result is a checkpoint of its own.** After the database restore, the helper
  writes `result.json`, then the checkpoint `rb-result-written`, then starts the old api, then
  `rb-started-old`. Resume at `rb-started-old`, or at `rb-result-written` with the old api healthy,
  marks `done` even when the request and the result are both gone (the old api settled them).
