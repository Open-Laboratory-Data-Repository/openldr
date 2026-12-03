# Releasing OpenLDR CE

The one-line installer (`install/install.sh`, `install/install.ps1`) pulls the
published images from GHCR. Until they are published, the installer scaffolds a
working directory but `docker compose pull` will fail — publish the images first.

**Before the images are published, run from source instead** with the developer
bootstrap (`install/development.sh` / `install/development.ps1`): it clones the
repo, `pnpm install`s, starts the dev backing services, resets the DB, and
prints the dev-run commands. See "Install from source" in the landing docs.

## Cutting a release

```
pnpm release --dry-run    # check every precondition, change nothing
pnpm release              # publish
```

The command refuses to publish a broken release. It checks all of these before anything is
pushed, and reports every problem at once:

1. Clean tree, on `main`, in sync with `origin`.
2. `package.json` version parses as `X.Y.Z` and is newer than the last release tag, `vX.Y.Z`.
   rc and demo tags such as `v0.1.12-rc.4` are test builds, so the check skips them. The first
   release has no tag to compare against, so this check is skipped.
3. No `vX.Y.Z` tag exists yet.
4. `:X.Y.Z` is not already published for **any** of the five images. All five are read, and the
   refusal names the ones that already carry the tag — a run that pushed some images and died
   before the rest leaves exactly that state.
5. `apps/web/src/landing/changelog.json` has no uncommitted changes. That is all this checks;
   it does **not** re-run the generator or compare its output, so it cannot tell a stale
   changelog from a fresh one. Precondition 1's clean-tree check already implies it. Run
   `pnpm make:changelog` and commit the result yourself before releasing.
6. Test gate green. The gate runs tests and typecheck in one turbo run, with `--force` so no
   result comes from cache, at `--concurrency=2`. A first failure is re-run alone, package by package, before it counts as a
   regression — this is usually a timeout under parallel load, not a real break (AGENTS.md
   `test-gate-flakiness-timeouts`). Which packages to retry is read out of turbo's own
   `Failed:` line; there is no operator-supplied override. The gate runs turbo with
   `--continue`, so one failure does not stop the others. It still refuses if turbo's `Tasks:`
   count shows any task that neither passed nor failed, because a retry vouches only for the
   tasks it re-runs. Before this, the 0.1.10 dry run reported green with three packages cut off
   mid-run.

Then it builds Studio, the launcher and the desktop app, and packs the three desktop archives
with their `SHA256SUMS` into `dist/desktop/vX.Y.Z/` (`pnpm pack:desktop all`). The pack checks
what is inside each archive. It also refuses when the built launcher imports a package at the top of a file that
the archive does not carry. Add such a package to `LAUNCHER_PACKAGES` in
`scripts/pack-desktop.ts`. 0.1.14-rc.1 shipped without `selfsigned`, and the desktop app stopped
at start with `ERR_MODULE_NOT_FOUND`. A failure here stops the release before anything is pushed, so the
same version can be run again. Then it pushes the five images, checks that every package is
public (it cannot make them public, see below), verifies by installing the published tag into a
clean directory, and only then creates the git tag, pushes it, and cuts the GitHub release with
`latest.json` attached. Last, it uploads `SHA256SUMS` and then the three archives to the release,
and reads the release back to check all four are on it.

**The tag is last on purpose.** A `vX.Y.Z` tag exists only if that release is complete and
verified — so a failure part-way through leaves no tag, and no lab ever sees a half-release.

That last step is three commands, not one: `git tag`, `git push origin vX.Y.Z`, then
`gh release create`. If either of the last two fails, the script asks origin whether the tag is
actually there and **deletes it from origin and from your clone** before exiting non-zero,
printing what it rolled back. It asks rather than assuming, because a push can update the ref
server-side and still fail on the way back. If a rollback command itself fails, the script
prints the exact `git push origin --delete` / `git tag --delete` to run by hand — do that before
retrying, or the next run refuses on "tag already exists".

**Two windows the rollback cannot cover.** If you Ctrl-C between the push and
`gh release create`, the signal reaches the child process and the cleanup may never run. And if
`gh release create` fails partway through uploading assets, it can leave a draft release behind,
which nothing checks for. In both cases: check
`https://github.com/Open-Laboratory-Data-Repository/openldr/releases` and `git ls-remote --tags
origin` before re-running. **This rollback path has never executed** — see "What is NOT proven
by tests".

**A failed desktop upload is not rolled back.** The upload runs after the release is public. It
sends `SHA256SUMS` first, in its own call, and the three archives only once that is up. The
install script picks the newest release that lists an archive for its system and then needs
`SHA256SUMS`, so a listed archive must never be there without it. If the upload fails, or the
read-back finds a file missing, the release and its tag stay. The script names each missing file
and prints the `gh release upload vX.Y.Z ... --clobber` commands to finish by hand, from the repo
root. If it cannot read the release back at all, it says the files could not be confirmed and
prints the commands for all four. The `latest.json` check works the same way, and its command
names the full path of the kept `latest.json`. The script removes the verification stack, keeps
its folder, prints every failure together, and exits non-zero.

To finish, run the printed commands. A re-run of `pnpm release` refuses, because the tag
exists. Upload the files already in `dist/desktop/vX.Y.Z/`. Do not pack again first: a new pack
makes new bytes, which would not match a `SHA256SUMS` already on the release.

### The release runs on Linux

From this change, `pnpm release` runs on Linux only. The pack copies symbolic links and file
modes into the macOS and Linux archives and calls GNU tar. Windows gives it none of these. The
Linux check is the first thing the script does, before the fetch and the test gate. On any other
system it refuses at once, dry run or not, and says to run it on the Linux release machine. The
release has run on Windows before. That no longer works.

The pack takes several minutes. It downloads Electron and the Postgres package for macOS and
Windows, so it needs the network. The three archives are about 515 MB, 603 MB and 566 MB, so the
upload is about 1.7 GB. They are written to `dist/desktop/vX.Y.Z/`, which git ignores.

### Upgrade guide checklist

Before `pnpm release`, update this release's upgrading guide in
`apps/web/src/docs/<version>/{en,fr,pt}/upgrading.md`. The command does not check it.

- [ ] Keycloak installs: the guide tells them to add `COMPOSE_PROFILES=keycloak` to `.env` on a one-line install, or to `.env.prod` from source, before they start the new compose file. Without it Keycloak silently stops starting and nobody can sign in. Re-running the one-line installer adds the line itself. See "Upgrading an install made before local sign-in" in `DEPLOYMENT.md`.

### The verification install leaves a stack running

Step 9 installs the published tag into a fresh `~/.cache/openldr-release/openldr-release-*` folder
and starts it, on **ports 80 and 443**. The folder is under the home directory because Docker
Desktop does not share `/tmp`, and the install mounts files from it. On 0.1.12 a `/tmp` folder
failed with "mounts denied" after the images were pushed. Stop anything else on ports 80 and 443
first, or this step fails the same way. What happens to it depends on how the run ends:

| Run ended | Stack | Directory |
|---|---|---|
| Released | removed with `docker compose down -v` | deleted |
| Dry run | never started | deleted (it was empty) |
| Released, but the desktop upload or the `latest.json` check failed | removed with `docker compose down -v` | **kept**, it holds `latest.json` |
| Failed | **kept running** | kept |

A failed run keeps everything on purpose: the stack's logs are the evidence when a release fails
verification, and a live stack lets you inspect it. The script prints the exact command to remove
it once you are done, `cd "<dir>" && docker compose down -v`.

Before this, nothing tore the stack down. Each release left a full second OpenLDR stack running
and holding 80 and 443, so the next release's verification install collided with it, and every
dry run left an empty directory behind.

Cleanup is best-effort. By the time it runs on the success path the tag and release are public
and irreversible, so a teardown that fails only warns, prints the command, and never reports the
release as failed. Free ports 80 and 443 before releasing either way.

It is run with `--require-ready`, which makes install.sh's readiness timeout **fatal**. Without
that flag install.sh warns and exits 0 on a timeout — deliberate, because a real lab install must
leave a slow stack up — and the release step read only the exit code, so a crash-looping API
would have been tagged and published behind a wall of warnings. The default is unchanged;
`pnpm release` is the only caller that passes the flag.

### A failed push can leave some images published

`scripts/build-and-push.sh` builds and pushes the five images in a loop. A failure in the middle
leaves the earlier ones pushed at `:X.Y.Z`. Precondition 4 then refuses the retry and names them.

`pnpm release` has no `--allow-overwrite`; it will keep refusing that version. Two ways out:

- **Bump the version** in `package.json` and release the new number. This is the safe one.
- Only if that tag was never announced: re-push by hand with
  `bash scripts/build-and-push.sh --allow-overwrite`, then release that version by hand.

### Package visibility is not something the API can set

There is no GitHub API to change a container package's visibility. Measured 2026-08-17:
`PATCH orgs/<org>/packages/container/<image>` with `visibility=public` returns 404. New GHCR
packages default to private, and one private image 401s and aborts the whole
`docker compose pull`. So `pnpm release` only **checks** visibility after the push — it does
not and cannot set it. If any package is still private, the script refuses to tag, prints that
image's settings-page URL, and stops:

```
https://github.com/orgs/Open-Laboratory-Data-Repository/packages/container/<image>/settings
```

Flip each one to public there by hand. A plain re-run of the same version does not work: the
images are already pushed by then, so precondition 4 refuses the version. Bump the version and
release again (0.1.16, 2026-12-03, stopped here on the new `openldr-updater` package). To avoid it,
make a new image's package public before its first release: push one throwaway tag of it, flip it,
then release.

### Prerequisites

Two separate credentials are needed here, and they are not interchangeable:

- **`gh` auth**, for the API checks — the overwrite guard, the visibility read-back, and
  creating the GitHub release. Run:
  `gh auth refresh -h github.com -s read:packages,write:packages`.
  `write:packages` implies read on GitHub, so a token that shows only `write:packages` in
  `gh auth status` is not a failed refresh — it already has what the release needs.
- **A `docker login ghcr.io` credential**, for the actual image push. This is a different
  credential from the `gh` CLI's own token. Log in with a token that has `write:packages` before
  running `pnpm release`.

  The plain `docker login ghcr.io -u <github-username>` prompt has failed before. This works on
  Linux, where the release now runs, once the `gh` token has `write:packages` (the refresh
  above):

  ```
  gh auth token | docker login ghcr.io -u <github-username> --password-stdin
  ```

  It prints `Login Succeeded`. It reuses the `gh` token, so no PAT needs pasting. Measured
  2026-10-14.

### The release key

Desktop installs update themselves from a release only when its `SHA256SUMS` carries a signature
they trust. `pnpm release` signs `SHA256SUMS` and uploads the signature as `SHA256SUMS.sig`.
It refuses to start when it cannot sign:

- `OPENLDR_RELEASE_KEY_FILE` is not set, or the file is not an Ed25519 key.
- `packages/core/src/release-keys.ts` is empty.
- The key in the file is not one listed in `release-keys.ts`.

Make the key once, on a machine kept offline:

```
pnpm release:keygen <out-folder>
```

It writes `<out-folder>/openldr-release-key.pkcs8`, readable only by you, and prints the public
key and its fingerprint. It refuses to overwrite a key file that is already there.

1. Paste the public key into `packages/core/src/release-keys.ts`, then commit and release that
   change like any other. Installs trust only the keys built into them.
2. Keep the private file offline, with a second copy somewhere safe. Never commit it, copy it to
   a server, or use it as a marketplace publisher key.
3. Before `pnpm release`, set `OPENLDR_RELEASE_KEY_FILE` to the private file's path.

A lost key cannot sign for installs that trust only it. To change keys:

1. Add the new public key beside the old one in `release-keys.ts`.
2. Sign that release with the **old** private key. Installs in the field trust only the old key,
   so they cannot check a release signed with the new key alone.
3. Sign later releases with the new key. Remove the old public key only once installs run a
   release that trusts the new one.

### Docker installs: IMAGES

A Docker install with self-update turned on (central management slice 5) updates from the
release's `IMAGES` file, never from tags. After step 7 pushes the six images (the sixth is
`openldr-updater`), the release reads each image's digest, copies the install files to
`dist/docker/v<version>/`, writes `IMAGES` and signs it as `IMAGES.sig` with the same release key
as `SHA256SUMS`. It does this before step 10, so a failure leaves no tag. Step 11 uploads the
install files first, then `IMAGES` and `IMAGES.sig`.

`IMAGES` names every image by digest and every install file by its asset name and SHA-256. The
install knows where each file goes; the list never names a path.

A release that needs a hand step on Docker installs, such as a new `.env` key, carries a
`release-manual.txt` at the repo root. Its text becomes the `manual` reason in `IMAGES`, and a
Docker install refuses to update itself to that release and shows the reason. Remove the file in
the next release.

### First release

`package.json` is currently at `0.1.0`, and `0.1.0` is already published: all five images
exist at `:0.1.0` and `:latest` (measured 2026-08-17; `openldr-api` alone carries 59 versions
from the old manual-publish flow). Precondition 4 will correctly refuse to re-cut `0.1.0` — so
the first `pnpm release` needs the version bumped to `0.1.1` or higher first. That refusal is
expected, not a bug.

### Releasing by hand

`scripts/build-and-push.sh` still works standalone and carries an overwrite guard of its own.
It is **not** the same one: it probes `openldr-api` only, where `pnpm release`'s precondition 4
reads all five images. Pass `--allow-overwrite` only to republish a version that was never
announced.

On Windows, `scripts/build-and-push.ps1` does the same job with the same guard. Its escape hatch
is `-AllowOverwrite`. It needs `gh` on the PATH with `read:packages`, or it refuses to push.

### What is NOT proven by tests

`scripts/release.ts` **has no unit tests, by design** — it only gathers facts and sequences
commands, and every decision it appears to make lives in `packages/release`, which is tested.
So nothing in the suite covers the code in that file: the `pnpm`/`gh` spawn helpers and their
Windows `shell: true` guard, the `gh api --paginate` wiring, the step-10 tag/push/release
sequence, or its rollback. Those are proven only by running a real release.

Nothing in the suite touches a real registry either, so the package-visibility read-back is
also real-release-only. The gate-retry loop is unproven against a genuinely red turbo run — the
tests exercise `parseFailedTasks` and `tasksNeverFinished` against captured output, not a live
failing suite.

The post-publish manifest check is the same: it fetches the direct release asset URL, retries
three times, and exits non-zero without rolling back the tag if the file is still unreadable or
names the wrong version. No test exercises that path.

The cleanup that follows is split the same way. `cleanupPlan`, which decides what to remove for
each outcome, is unit-tested in `packages/release/src/cleanup.test.ts`. The code that acts on it,
`docker compose down -v` and deleting the directory, is real-release-only, and so is its
guarantee of never failing the release. A dry run cannot exercise it either: once `v<version>`
is tagged, preconditions 2 and 3 both refuse, and they run before step 9 ever creates the
directory. The first release after this change is its first real run.

The desktop packages are split the same way. `desktopPackRefusal`, `desktopAssetNames`,
`desktopArchiveNames`, `missingDesktopFiles`, `missingDesktopAssets`, `uploadFailureMessage` and
`uploadUnconfirmedMessage` are unit-tested in `packages/release/src/desktop-release.test.ts`, and
the outcome that keeps the folder after a failed check is tested in `cleanup.test.ts`. The Linux
check at the start, where the pack step sits in the sequence, the check of the four files on disk,
the upload in two calls, the read-back of the release's assets, and the single exit after cleanup
are proven only by a real release. A dry run prints the build, pack and upload commands and runs none of them.
The macOS and Windows archives are never run on the release machine. The pack checks what is
inside them, and nothing starts them. Whether they work is not proven, and waits for the operator.

What *is* unit-tested, with injected inputs: semver comparison, each precondition's refusal,
the manifest shape, the registry probes (`tagExistsInRegistry`, `imagesWithTag`,
`findPrivatePackages`) including their fail-closed behaviour on an unreadable body, pagination
across `gh api --paginate` pages (`parseGhPages`), `build-and-push.sh`'s overwrite guard against
a fake `gh`, `install/lib/resolve-version.sh`, and `install.sh`'s readiness gate — that a
timeout warns and exits 0 by default, and exits non-zero under `--require-ready`. Those shell
tests run the real scripts against fake `gh`/`docker`/`curl` binaries on `PATH`; they are in
`packages/release/src/shell.test.ts` and take about 35s.

The installer's `--version` flag defaults to `latest`, the moving tag — no release has
published `latest.json` yet, so defaulting to `auto` would break the one-line install today.
Pass `--version auto` to resolve the newest published release into a concrete
`OPENLDR_VERSION` written to `.env`; pass `--version 0.1.9` to pin deliberately. If `auto`
cannot resolve, the installer stops rather than falling back to `latest`, so a lab never
silently ends up on a moving tag. This default flips to `auto` once the first release publishes
`latest.json` — it has not yet.

### Installs learn about a release from `latest.json`

The update check in **Settings → General** reads the `latest.json` attached to the newest
release (`packages/bootstrap/src/update-check.ts`). It follows `releases/latest`, so cutting a
release needs no extra step for this — the attach already happens in step 10. But it means an
install only learns about versions published *after* the release that first shipped the update
check.

## Verifying the installer end-to-end

After the first push:

```
bash install/install.sh --dir /tmp/openldr-e2e --version 0.1.0
```

Expected: the stack pulls, comes up healthy, and https://localhost serves the
studio SPA.

## Follow-up (Approach B)

Automate build + push + a GitHub release (with the compose bundle attached) via
GitHub Actions on tag push. Not yet implemented.
