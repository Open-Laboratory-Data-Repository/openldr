# Central management slice 4: the desktop app and the launcher update OpenLDR

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When a site admin approves a plan that names a newer OpenLDR version, a desktop app or launcher install downloads that release, checks its signature, swaps it in, starts it, and puts the old version back if the new one does not start.

**Architecture:** The release gains one file, `SHA256SUMS.sig`, an Ed25519 signature over the `SHA256SUMS` file it already publishes. The plan gains `openldrVersion`. On approval the server writes `update/request.json` in the data folder and asks its launcher to stop. Whatever outlives the server downloads and checks the release while nothing is replaced yet: the desktop app, or the launcher's own exit path on a launcher-only install. A small helper script then waits for the app to exit, swaps the folders, starts the new version, and rolls back if the new server does not write its "started" result in time.

**Tech Stack:** TypeScript, Node `crypto` (Ed25519), Fastify, Kysely, Electron, POSIX sh and PowerShell helper scripts, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-central-management-design.md`, section "Slice 4", plus "Approval at the site" for the order of steps.

## Global Constraints

- Nothing central sends takes effect until a site administrator approves it at the site.
- An update must never leave a site with no working OpenLDR and no way back. The old version stays on disk.
- The release key is new and used only to sign releases. The operator holds it offline. It is not the marketplace publisher key.
- Sites always call out. Central never reaches into a site.
- No product-specific code in core.
- Studio follows AGENTS.md section 5: actions in a `⋯` dropdown, sheets not dialogs, shadcn only, label-left forms, pagination on every table, `h-dvh` not `h-screen`.
- Every user-facing string in en, fr and pt. No em dashes, no emoji.
- Destructive CLI commands refuse without `--force`. Shared logic lives in `@openldr/bootstrap`.
- Only Linux is proven for the desktop app. Say so wherever a Windows or macOS path is built and not run.
- Gate: `pnpm turbo run test --force --concurrency=2 --continue` and `pnpm turbo run typecheck --force --concurrency=2`, both exit 0.

## Rulings made in this plan

1. **The release already publishes `SHA256SUMS`.** See `packages/release/src/desktop-release.ts:8`, uploaded first at `scripts/release.ts:538-548`. The spec says the release has no file hash. It has one. This slice adds only the signature over it.
2. **Signature format.** Ed25519 over the exact bytes of `SHA256SUMS`, written as base64 to `SHA256SUMS.sig`. It uses Node's own `crypto`, the same calls as `packages/marketplace/src/signing.ts`. The public keys are pinned as SPKI DER in base64, in a list. A key can then be rotated by shipping a version that trusts both.
3. **A release folder knows it is one.** The pack writes `openldr-release.json` (`{ "version", "system" }`) in the archive's top folder. A launcher with no such file beside it runs from source code, and the plan step tells the admin to update it with git.
4. **Plan field.** `openldrVersion?: string`, a plain version that `parseSemver` accepts. A plan never moves OpenLDR back: an older version is a step with a problem, and an equal one is no step.
5. **Order.** Plugins, packs, settings, then OpenLDR last, as the spec says. There is one exception, also from the spec. When a plugin or pack in the same plan needs a newer OpenLDR (`requiredNewerCe`), and the plan's version meets that need, OpenLDR goes first. The rest then runs after the restart under the same approval.
6. **Files.** `<dataDir>/update/request.json` and `<dataDir>/update/result.json`, each written to a temporary name and then renamed. The spec leaves the place and the format to the builder.
7. **New plan state `updating`.** `received_plan.state` is plain text with no check (`148_site_plans.ts:33`), so no migration is needed. A plan that arrives while the state is `updating` does not replace the current one, the same rule as `applying`.
8. **The swap runs in a helper script, after the app exits.** Windows cannot rename a folder that holds a running program. The helper is first copied out of the install folder, into `<dataDir>/update/helper/`. It is `update-helper.sh` on Linux and macOS, and `update-helper.ps1` on Windows.
9. **Health.** The new server writes `result.json` with `outcome: 'updated'` once it is listening. The helper waits 180 seconds for it, then rolls back. The plan's revision then fails with the reason.
10. **Connect mode** gets no plan. When the server it shows runs a newer version, the app offers its own update. It swaps itself with the same helper, in `--app-only` mode.

## Review Focus

1. A download cut short, or a release whose `SHA256SUMS.sig` is missing, wrong, or signed by another key. This must stop before anything moves, and the site keeps running the old version. Pinned in Task 6.
2. Power lost during the swap. The next helper run finds `.old` with no install folder and puts it back. Pinned in Task 7.
3. A new plan revision arriving while the site is `updating`. It must not replace the plan being applied. Pinned in Task 4.
4. The new version starts, but its database migration fails. There is no `result.json`, so the helper rolls back, and the old version then refuses the newer database. Pinned in Task 7. The docs must say what to do (Task 11).
5. Two approvals at once, from Studio and the CLI. They must not write two requests or stop twice. Pinned in Task 4.

## Changes after Codex's plan review (relay #705)

These override the task text below where they differ.

**A. Keys (Tasks 1, 2, 12).** `RELEASE_PUBLIC_KEYS` holds production keys only, and is empty until the operator makes the release key. The tests make their own pairs. `scripts/release.ts` refuses to publish when the list is empty, and checks the new signature against that same list before uploading. The live check adds its throwaway key in a scratch commit that is never merged. The docs say an install running a release from before this slice updates by hand once, with the installer, to the first signed version.

**B. One id per attempt (Tasks 4, 5, 7).** `UpdateRequest` gains `attempt: string`, a new UUID per approval. Three files, each named for the attempt so a retry of the same version never reads an old one:
- `update/request.json`: written by the server, and read by everyone.
- `update/started-<attempt>`: written by the new server once it listens. Only the helper waits on it. `finishUpdate` never deletes it, and at boot it removes `started-*` files for other attempts.
- `update/result.json`: written only by the helper (on `rolled_back`) or by the app (on `failed`, before any swap). It carries `attempt`, and a result for another attempt is ignored.

`finishUpdate` treats it as updated when the running version equals `request.version` and `started-<attempt>` exists. It treats it as failed when `result.json` names this attempt.

**C. Approval after the restart (Tasks 4, 5).** `UpdateRequest` also keeps:
- `approver: { id: string | null; name: string; capabilities: string[] | 'all' }`;
- `reviewed: ReviewedCapabilities`, the existing per-plugin map from `apply-site-plan.ts:75` (plugin id to the permissions shown at approval). A permission approved for one plugin never covers another (relay #707);
- `done: PlanStepResult[]`, the steps already run.

With `then: 'continue'`, `finishUpdate` does three things first:
- it checks that the approver still exists and still holds `central.approve`;
- it works the difference out again;
- it checks every remaining plugin step's permissions against `reviewed[pluginId]`;
- it works out the approver's current grant limits again, before any plugin or pack installs.

If any of those fails, it runs nothing. The plan goes back to `waiting`, with the note "Approve again: {reason}", and the update step counts as done.

**D. Recovery at each boundary (Tasks 4, 5, 7).** The order is: database `applying` to `updating`, then write the request, then stop. Each case below is tested.

| Interrupted after | Next start finds | It does |
|---|---|---|
| the state change, before the request | `updating`, no request | plan `failed`: "The update did not start." |
| the request, before the stop | `updating`, request, running = `from` | asks the host to stop again for that attempt. Without a host, plan `failed`. |
| the stop, before the helper starts | the desktop app or launcher starts the old version | same as the row above, so the update runs again |
| the swap (power cut) | `<root>.old`, no `<root>` | the helper's `--recover`, or the installer, puts `.old` back. The app can't run, so the copy of the helper in `<dataDir>/update/helper/` is the way back, and the docs give its command. |

The helper never deletes `<root>.old` unless `<root>` exists and its marker names `from`. A rollback keeps `<root>.failed` for inspection, and removes only an older `.failed`.

**E. Stop the exact process (Task 7).** The helper records the PID it started. On a timeout it stops that PID: SIGTERM, then SIGKILL after 15 seconds, or `Stop-Process` on Windows. It confirms the process is gone before touching files. A launcher is also asked to `stop` first. In `--app-only` mode, only the PID is used.

**F. The database (Tasks 5, 7, 11).** After the launcher has stopped Postgres, and before the helper starts the new version, `<dataDir>/postgres` is copied to `<dataDir>/update/postgres-<attempt>`. The update refuses to start when free disk space is less than 1.2 times that folder's size, and says so in the plan result. A rollback puts that copy back before starting the old version. A success keeps the copy until the next update, so the operator can still go back by hand. The docs give the offline restore: stop OpenLDR, put the copy back, then run the old version's folder. The copy is made by the desktop app or the launcher, in Task 8. The helper only restores it.

---

### Task 1: Release signature: keys, signing, checking

**Files:**
- Create: `packages/core/src/release-signature.ts`, `packages/core/src/release-signature.test.ts`
- Create: `packages/core/src/release-keys.ts` (the pinned public keys)
- Create: `scripts/release-keygen.ts`, and add `"release:keygen": "tsx scripts/release-keygen.ts"` to the root `package.json`
- Modify: `packages/core/src/pure.ts` (export the new functions)

**Interfaces:**
- Produces:
  - `signReleaseSums(sums: Uint8Array, privateKeyPkcs8Der: Uint8Array): string`, which returns base64.
  - `verifyReleaseSums(sums: Uint8Array, signatureBase64: string, publicKeysSpkiBase64: readonly string[]): boolean`.
  - `RELEASE_PUBLIC_KEYS: readonly string[]`.
  - `RELEASE_SIG_NAME = 'SHA256SUMS.sig'`.

- [ ] **Step 1: Write the failing tests** in `release-signature.test.ts`:
  - A pair from `generateKeyPairSync('ed25519')` signs and verifies.
  - One changed byte in the sums fails.
  - A signature from another key fails.
  - A list holding a wrong key, then the right key, passes.
  - An empty list, an empty signature, and a signature that is not base64 all return false and never throw.
  - `RELEASE_PUBLIC_KEYS` is a non-empty list, and each entry loads with `createPublicKey({ format: 'der', type: 'spki' })` as an Ed25519 key.
- [ ] **Step 2: Run** `pnpm --filter @openldr/core test -- release-signature`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** both functions with `crypto.sign(null, ...)` and `crypto.verify(null, ...)`. `verifyReleaseSums` catches every error and returns false. For now, `release-keys.ts` holds one throwaway key. A comment says the operator's key replaces it before the first signed release (Task 2, Step 5).
- [ ] **Step 4: Write `scripts/release-keygen.ts <out-folder>`.**
  - It writes `openldr-release-key.pkcs8` with mode 0600, and refuses to overwrite an existing one.
  - It prints the public key in base64 and its SHA-256 fingerprint.
  - It tells the person to keep the private file offline, and to paste the public key into `packages/core/src/release-keys.ts`.
- [ ] **Step 5: Run** the tests. Expected: PASS. Also run `pnpm release:keygen $(mktemp -d)` once, and confirm the file mode is `-rw-------`.
- [ ] **Step 6: Commit** `feat(release): sign SHA256SUMS with a release key, and check it against pinned keys`.

### Task 2: The release publishes the signature and the release marker

**Files:**
- Modify: `packages/release/src/desktop-release.ts` (asset names), `packages/release/src/desktop-pack.ts` (marker file and archive entry check), `scripts/release.ts`, and their tests

**Interfaces:**
- Consumes: Task 1's `signReleaseSums`, `verifyReleaseSums`, `RELEASE_PUBLIC_KEYS` and `RELEASE_SIG_NAME`.
- Produces:
  - `desktopAssetNames(version)` returns `['SHA256SUMS', 'SHA256SUMS.sig', ...archives]`.
  - Every archive's top folder holds `openldr-release.json`, shaped `{ "version": string, "system": DesktopSystem }`.
  - `RELEASE_MARKER_NAME = 'openldr-release.json'`.

- [ ] **Step 1: Write the failing tests:**
  - `desktopAssetNames('0.1.16')` has `SHA256SUMS.sig` second.
  - The upload commands send `SHA256SUMS` and `SHA256SUMS.sig` together and first, then the archives.
  - `checkArchiveEntries` accepts `<root>/openldr-release.json`, and reports an archive without it.
  - The release refuses to start when `OPENLDR_RELEASE_KEY_FILE` is unset, cannot be read, or holds a key whose public half is not in `RELEASE_PUBLIC_KEYS`. The message names `pnpm release:keygen`.
- [ ] **Step 2: Run** `pnpm --filter @openldr/release test`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - The pack writes the marker before taking the archive's hash.
  - `scripts/release.ts` checks the key with its other preconditions, before any tag.
  - After `SHA256SUMS` is written, the release signs it, and checks the signature with `verifyReleaseSums` before uploading.
  - `missingDesktopAssets` counts the new file.
- [ ] **Step 4: Run** the tests. Expected: PASS. Then run `pnpm release --dry-run` with a throwaway key file whose public half is in the list. It prints both upload commands and refuses nothing else.
- [ ] **Step 5: Operator step, not code.** Before the first real release after this slice, the operator runs `pnpm release:keygen` offline and sends the public key. One commit then replaces the throwaway key with it. Record this in the ledger. The live check (Task 12) uses the throwaway key.
- [ ] **Step 6: Commit** `feat(release): publish SHA256SUMS.sig and a release marker in each desktop archive`.

### Task 3: The plan names an OpenLDR version

**Files:**
- Modify:
  - `packages/sync/src/site-plan.ts` and its test
  - `packages/bootstrap/src/site-plans.ts` (the central save)
  - the CLI file holding `runSyncPlanSet`, `packages/cli/src/program.ts`, `packages/cli/src/command-meta.test.ts`
  - `apps/studio/src/pages/settings/SitePlanTab.tsx` and its test, `apps/studio/src/api.ts`
  - i18n in en, fr and pt

**Interfaces:**
- Produces:
  - `SitePlan.openldrVersion?: string`.
  - CLI: `openldr sync plan set <siteId> --openldr <version>`. `--openldr none` removes it.
  - The Studio Plan tab gets an "OpenLDR version" field, label left. Empty means central has no view.

- [ ] **Step 1: Write the failing tests:**
  - `parseSitePlan` keeps `openldrVersion: '0.1.16'`.
  - It refuses `'latest'`, `'0.1'`, `''`, a number, and a string longer than 200.
  - A plan without the field still parses.
  - Central's save refuses a bad version with the same 400 as the other fields.
  - The CLI sets and clears the field, and `command-meta.test.ts` lists `--openldr`.
  - The Plan tab saves `openldrVersion` and shows the saved one.
- [ ] **Step 2: Run** the sync, bootstrap, CLI and Studio tests named above. Expected: FAIL.
- [ ] **Step 3: Implement.** Check the version with `parseSemver` from `@openldr/core/pure`. Update the comment at the top of `site-plan.ts` that says there is no OpenLDR version.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(central): a site's plan can name the OpenLDR version it should run`.

### Task 4: The site works out the update step and applies it

**Files:**
- Create: `packages/bootstrap/src/update-files.ts` and its test
- Modify: `packages/bootstrap/src/plan-difference.ts`, `packages/bootstrap/src/apply-site-plan.ts`, `packages/db/src/received-plan-store.ts`, and their tests; `packages/config` (two new optional values, below)

**Interfaces:**
- Consumes: Task 3's `SitePlan.openldrVersion`.
- Produces:
  - `PlanStep` gains `{ kind: 'openldr'; id: 'openldr'; from: string; to: string; first: boolean; problem: string | null }`.
  - `PlanStepResult.kind` gains `'openldr'`.
  - `ReceivedPlanState` gains `'updating'`. `ReceivedPlanStore.startUpdate(revision): Promise<boolean>` moves the plan from `applying` to `updating`. `finish` also accepts `updating` as a source state.
  - In `update-files.ts`:
    - `interface UpdateRequest { version: string; from: string; revision: number; approvedBy: string; requestedAt: string; then: 'finish' | 'continue' }`
    - `interface UpdateResult { version: string; from: string; outcome: 'updated' | 'rolled_back' | 'failed'; error: string | null; at: string }`
    - `writeUpdateRequest(dataDir, req)`, `readUpdateRequest(dataDir): UpdateRequest | null`, `writeUpdateResult(dataDir, res)`, `readUpdateResult(dataDir): UpdateResult | null`, `clearUpdateFiles(dataDir)`.
    - Each write goes to a temporary name, then a rename. Each read returns null for a missing or malformed file.
  - Config gains `OPENLDR_DATA_DIR` and `OPENLDR_RELEASE_DIR`, both optional, set by the launcher (Task 5).
  - `AppContext.host?: { stopForUpdate(version: string): void }`, given by the launcher. It is absent in Docker and in `apps/server dev`.

- [ ] **Step 1: Write the failing tests:**
  - `update-files`:
    - A round trip.
    - A malformed file reads as null.
    - A write leaves no temporary file behind.
  - `planDifference` with `openldrVersion`:
    - Equal to the running version: no step.
    - Newer: a step with `problem: null`.
    - Older: a step with the problem "A plan never moves OpenLDR back: this site runs 0.1.16 and the plan names 0.1.15."
    - `installKind` docker: the problem "This server runs in Docker. Update it by hand, as the upgrading guide says."
    - No `OPENLDR_RELEASE_DIR`: the problem "This copy runs from source code. Update it with git."
    - No `host`: the problem "This server cannot restart itself."
    - A plugin whose `requiredNewerCe` the plan's version meets: `first: true`.
  - `applySitePlan`:
    - The update step runs last. It writes the request with `then: 'finish'`, moves the plan to `updating`, calls `host.stopForUpdate`, and returns without a result.
    - With `first: true`, the update runs before any other step, with `then: 'continue'`.
    - A step with a problem fails the plan, as in slice 2, and writes no request.
    - A second approval while `updating` gets `StalePlanError`.
    - A new revision received while `updating` is not stored.
- [ ] **Step 2: Run** `pnpm --filter @openldr/bootstrap test -- plan-difference apply-site-plan update-files` and `pnpm --filter @openldr/db test -- received-plan`. Expected: FAIL.
- [ ] **Step 3: Implement.** The Studio sheet words the step as "Update OpenLDR {from} to {to}". `recoverInterrupted` (slice 2) leaves `updating` alone, because Task 5's boot step owns it.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(central): an approved plan can ask this site to update OpenLDR`.

### Task 5: The launcher stops for an update, and the server finishes one at boot

**Files:**
- Modify: `apps/standalone/src/commands.ts`, `apps/standalone/src/environment.ts`, `apps/standalone/src/events.ts`, and their tests
- Create: `packages/bootstrap/src/finish-update.ts` and its test. Call it from `index.ts` at server start, where `recoverInterruptedJobs` runs.

**Interfaces:**
- Consumes: Task 4's update files, the `updating` state, and `AppContext.host`.
- Produces:
  - The launcher passes in `host.stopForUpdate`. It stops the server the same way `stop` does, emits `{ event: 'stopped', result: 'clean', update: '<version>' }`, and exits with code 0.
  - The launcher always sets `OPENLDR_DATA_DIR`. It sets `OPENLDR_RELEASE_DIR` only when `openldr-release.json` sits in the folder above its own entry and names the version the launcher reports.
  - What a launcher-only install does after the stop comes in Task 8, once Tasks 6 and 7 exist. Until then the launcher just exits.
  - `finishUpdate(ctx, now): Promise<void>` runs at boot. It audits the outcome the way slice 2 audits a plan apply, with "requested by <central user>" in the details:
    - A request, plus a result for the running version with `outcome: 'updated'`, finishes the plan as `applied`. When `then: 'continue'`, it runs the remaining steps first.
    - A result of `rolled_back` or `failed` finishes the plan as `failed`, with the step `{ kind: 'openldr', ok: false, error }`.
    - It then clears both files.
    - A request with no result, for a version that is not running, is left for the helper.
    - With no request, it does nothing.
  - The new server writes `result.json` (`outcome: 'updated'`) as soon as it listens, when a request names its own version. That is the helper's health signal.

- [ ] **Step 1: Write the failing tests:**
  - The `stopped` event carries `update`.
  - `OPENLDR_RELEASE_DIR` is set only beside a matching marker.
  - Each `finishUpdate` case above, on pg-mem.
  - The plan result reaches the outbound sender, so central sees the outcome.
- [ ] **Step 2: Run** the standalone and bootstrap tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(standalone): stop for an approved update, and finish it at the next start`.

### Task 6: Fetch, check and unpack a release

**Files:**
- Create the package `packages/self-update` (`@openldr/self-update`), with no Electron import: `src/fetch-release.ts`, `src/unpack.ts`, `src/index.ts`, and tests

**Interfaces:**
- Consumes:
  - Task 1's `verifyReleaseSums`, `RELEASE_PUBLIC_KEYS` and `RELEASE_SIG_NAME`.
  - Task 2's `archiveName`, `desktopLayout`, `checkArchiveEntries` and `RELEASE_MARKER_NAME`.
  - If importing `@openldr/release` would pull build tools into the app, move those four into `@openldr/self-update`. Task 6 decides, and records the choice in the ledger.
- Produces: `prepareUpdate(input: { version: string; system: DesktopSystem; installRoot: string; workDir: string; base?: string; keys?: readonly string[]; fetch?: typeof fetch }): Promise<{ newRoot: string }>`. It:
  1. downloads `SHA256SUMS`, `SHA256SUMS.sig` and the archive to `workDir`;
  2. verifies the signature, then the archive's SHA-256;
  3. unpacks to `<installRoot>.new`;
  4. checks the entries, and checks that the marker names `version`.

  The default `base` is the GitHub download address the installer uses. `OPENLDR_UPDATE_BASE` overrides it, for the live check.

- [ ] **Step 1: Write the failing tests** against a local `http.createServer` serving fixture files signed with a test key:
  - A good release unpacks to `<root>.new`.
  - Each of these throws a plain-words error, and leaves no `<root>.new` and no partial download:
    - a missing `.sig`;
    - a wrong signature;
    - a key not in the list;
    - a changed byte in the archive;
    - an archive with no marker;
    - a marker naming another version.
  - A download that stops half way throws and cleans up.
  - An existing `<root>.new` from an earlier failed run is replaced.
- [ ] **Step 2: Run** `pnpm --filter @openldr/self-update test`. Expected: FAIL.
- [ ] **Step 3: Implement.** Unpack `.tar.gz` with the system `tar`, as the installer does. Unpack `.zip` with `adm-zip`, already a dependency of `packages/bootstrap`. Download to a temporary file, then rename it.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(self-update): fetch a release, check its signature and hash, and unpack it beside the install`.

### Task 7: The helper script swaps, starts, and rolls back

**Files:**
- Create: `apps/desktop/update/update-helper.sh` and `apps/desktop/update/update-helper.ps1`. Include both in the pack (the `desktop-pack.ts` layout and entry check).
- Create: `packages/release/src/update-helper-shell.test.ts`, using the same harness as `desktop-shell.test.ts`

**Interfaces:**
- Consumes: Task 4's `result.json`, and Task 6's `<root>.new`.
- Produces: `update-helper.sh --install <root> --data <dataDir> --wait-pid <pid> --start <command> [--start-arg <a>]... --version <v> --from <v> [--app-only] [--timeout 180]`. The `.ps1` takes the same names. Its steps:
  1. Wait up to 60 seconds for the PID to exit.
  2. Remove an older `<root>.old`. Rename `<root>` to `<root>.old`, then `<root>.new` to `<root>`.
  3. Start the command, detached.
  4. Wait for `result.json` naming `version` with `outcome: 'updated'`. In `--app-only` mode, wait instead for `<dataDir>/update/started-<version>`, written by the new app.
  5. On a timeout:
     - stop the new version with `<root>/openldr-standalone stop --data-dir <dataDir>`;
     - rename `<root>` to `<root>.failed`, and `<root>.old` back to `<root>`;
     - write `result.json` with `outcome: 'rolled_back'` and the error "OpenLDR {version} did not start within {n} seconds, so {from} was put back.";
     - start the old version.
  6. Before step 1, if there is a `<root>.old` and no `<root>`, put `.old` back first. That is a power cut during step 2.

- [ ] **Step 1: Write the failing tests.** Run the real `sh` script against fake install folders whose start command is a small script.
  - A new version that writes its result is kept, and `.old` holds the old one.
  - A new version that writes nothing is rolled back within the timeout (use `--timeout 3`). `result.json` says `rolled_back`, and the old version was started.
  - A `.old` with no install folder is restored before anything else.
  - A path with a space works.
  - The `.ps1` is read as text and checked for the same steps and argument names. Nothing here runs PowerShell, as in `desktop-shell.test.ts`.
- [ ] **Step 2: Run** `pnpm --filter @openldr/release test -- update-helper`. Expected: FAIL.
- [ ] **Step 3: Implement** both scripts. Reuse the installer's rules for safe paths: never touch a path outside the install root's parent folder, and never the data folder.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(desktop): a helper script swaps in an update, starts it, and rolls back if it does not start`.

### Task 8: The desktop app and a launcher-only install run an approved update

**Files:**
- Modify: `apps/desktop/src/controller.ts`, `apps/desktop/src/main.ts`, `apps/desktop/src/strings.ts`, the status page under `apps/desktop/pages/`, and their tests
- Modify: `apps/standalone/src/commands.ts` and its test (the launcher-only path)

**Interfaces:**
- Consumes: Task 5's `stopped` event with `update`, Task 6's `prepareUpdate`, and Task 7's helper.
- Produces:
  - A new screen, `{ screen: 'updating'; version: string; step: 'download' | 'check' | 'restart' }`.
  - On `stopped` with `update`, the controller:
    1. shows that screen and calls `prepareUpdate`;
    2. copies the helper to `<dataDir>/update/helper/`;
    3. starts the helper, detached, with the app's PID and the app binary as `--start`;
    4. quits.
  - When `prepareUpdate` throws, it writes `result.json` as `failed` with the error, and starts the launcher again. The status page shows the reason.
  - On a launcher-only install (`OPENLDR_INSTALL_KIND` is not `desktop`), the launcher does the same after its stop: `prepareUpdate`, copy the helper, start it detached with its own PID and `<root>/openldr-standalone start --data-dir <dataDir>` as `--start`, then exit. If `prepareUpdate` fails, it writes `result.json` as `failed` and starts the server again instead of exiting.

- [ ] **Step 1: Write the failing tests,** with fakes for `prepareUpdate`, spawn and quit:
  - The order: the screen shows, then prepare, the helper is copied, the helper starts with the right arguments, and the app quits.
  - A prepare failure starts the launcher again and never starts the helper.
  - The launcher-only path, with the same fakes: prepare, helper started with the launcher's own start command, exit. A prepare failure starts the server again.
  - The strings exist in en, fr and pt.
- [ ] **Step 2: Run** `pnpm --filter @openldr/desktop test`. Expected: FAIL.
- [ ] **Step 3: Implement.** The words: "Updating OpenLDR to {version}", "Downloading", "Checking the download", "Restarting". The helper's start command for the app is the binary at `desktopLayout(system).binary`, under the install root.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(desktop): run an approved OpenLDR update and restart into it`.

### Task 9: A desktop app in connect mode offers its own update

**Files:**
- Modify: `apps/desktop/src/remote-controller.ts`, `apps/desktop/src/tray-menu.ts`, `apps/desktop/src/strings.ts`, and their tests

**Interfaces:**
- Consumes: Task 6, and Task 7 in `--app-only` mode.
- Produces:
  - When the server it shows reports a version newer than the app's own (the `/api/health` version), the tray menu gains "Update this app to {version}". The status page shows one line saying the same.
  - Choosing it runs `prepareUpdate` into the app's own folder, then the helper with `--app-only`, then quits.
  - The new app writes `<userData>/update/started-<version>` once its window loads.
  - Nothing happens until the person chooses it.

- [ ] **Step 1: Write the failing tests:**
  - No item when the versions are equal, or the server is older.
  - The item appears when the server is newer.
  - Choosing it calls prepare, then the helper with `--app-only`, then quit.
  - A failure leaves the app running and shows the reason.
- [ ] **Step 2: Run** the desktop tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(desktop): in connect mode, offer to update this app when the server runs a newer version`.

### Task 10: Studio and the CLI show the update

**Files:**
- Modify:
  - `apps/studio/src/pages/settings/CentralChanges.tsx`, `CentralChangesSheet.tsx`, `SitePlanTab.tsx` (the result line), `apps/studio/src/api.ts`, i18n in en, fr and pt
  - `packages/cli/src/central.ts` (the `central changes` text)
  - their tests

**Interfaces:**
- Consumes: Task 4's `openldr` step and `updating` state, and Task 5's results.
- Produces:
  - The sheet lists "Update OpenLDR 0.1.14 to 0.1.16" last. When `first` is set, it lists the step first, followed by "then the rest after the restart".
  - While the plan is `updating`, the page shows the state "Updating to 0.1.16", and the row menu holds only "View changes".
  - A failed update shows its error under the state, as other failures do.
  - The confirm before approval says "OpenLDR will restart. Sign-ins end for a few minutes."
  - `central changes` prints the same words.

- [ ] **Step 1: Write the failing tests** for each line above. Add a check at 375 px width that the row menu stays on screen, the phone rule from slice 3.
- [ ] **Step 2: Run** the Studio and CLI tests. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(studio): show an OpenLDR update in Central changes, while it runs and after`.

### Task 11: Docs

**Files:**
- Modify:
  - in-app: `apps/studio/src/docs/0.1.8/{en,fr,pt}/central-changes.md` and `sync.md`
  - web: `apps/web/src/docs/0.1.8/{en,fr,pt}/desktop-app.md`, `upgrading.md` and `lab-setups.md`
  - the release runbook that `scripts/release.ts` points to

**Interfaces:**
- Consumes: the words fixed in Tasks 8 to 10.

- [ ] **Step 1: Write:**
  - In-app `central-changes.md`: how to approve an update, what the site sees while it runs, and what a rollback looks like.
  - In-app `sync.md`: setting the OpenLDR version in a site's plan, with `--openldr`.
  - Web: Docker servers still update by hand, and a source checkout updates with git.
  - After a rollback, a newer database stays, and the old version refuses it. Say to restore the backup, or approve the update again once the cause is fixed.
  - The release runbook: `pnpm release:keygen`, where the key is kept, and that the release refuses to run without it.
  - Every bold label matches the Studio string in that language.
- [ ] **Step 2: Run** `pnpm --filter @openldr/studio test -- docs` and `pnpm --filter @openldr/web test`. Expected: PASS. Check for em dashes: `grep -c "—"` on each changed file prints 0.
- [ ] **Step 3: Commit** `docs: OpenLDR updates from central, in en, fr and pt`.

### Task 12: Gate and live check

- [ ] **Step 1: Run the full gate.** Expected: both commands exit 0.
- [ ] **Step 2: Ask the operator before the live check.** The setup:
  - the branch central on 3300, with a scratch Postgres;
  - the dev Keycloak, for logins only;
  - two desktop releases packed from this branch as 0.1.97 and 0.1.98, signed with the throwaway key, and served from a local folder through `OPENLDR_UPDATE_BASE`;
  - a desktop install of 0.1.97 in a scratch HOME on Linux.
- [ ] **Step 3: Check:**
  - An approved plan with `openldrVersion: 0.1.98` updates and keeps `.old`. Central sees `applied`, and version 0.1.98 in the next report.
  - A 0.1.98 built to fail at start rolls back to 0.1.97 within the timeout, and central sees the error.
  - A changed byte in the archive stops the update before anything moves.
  - A plan with a plugin that needs 0.1.98 updates first, then installs the plugin.
  - Connect mode offers the app update.
  - Screenshots at 375 px go on the operator's Artifact page.
- [ ] **Step 4: Say what was not run:** Windows and macOS. Ask the operator whether to run the Windows path on the Windows laptop.
- [ ] **Step 5: Tear down** by PID and port. Revoke the site, and remove the scratch HOME.
