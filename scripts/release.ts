// Publishes a release: six images, a verified GitHub release, a latest.json asset, and the
// desktop packages with their SHA256SUMS.
//
// The value of this script is what it refuses to do. Every precondition is checked before
// anything is pushed, and the git tag is created LAST — so a failure during verification leaves
// no tag behind, and no lab ever sees a half-release. The tag/push/release sequence at the end
// is three commands, so it unwinds the tag itself if a later one fails (see step 10).
//
//   pnpm release            # publish
//   pnpm release --dry-run  # check preconditions, print commands, change nothing
//
// This file gathers facts and sequences commands. Every decision it appears to make lives in
// @openldr/release, where it is unit-tested; nothing here decides anything on its own.
//
// The consequence: this file has NO tests. The sequencing, the spawn helpers, and the step-10
// rollback are proven only by a real release. RELEASE.md says so under "What is NOT proven by
// tests" — keep that list honest when editing here.

import { execFileSync, spawn } from 'node:child_process';
import { existsSync, writeFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

import { resolveGitBash } from '../packages/release/src/git-bash';
import { cleanupPlan, teardownCommand, type CleanupPlan } from '../packages/release/src/cleanup';
import { buildReleaseManifest, parseReleaseManifest } from '../packages/release/src/manifest';
import { evaluatePreconditions, newestReleaseTag, type ReleaseFacts } from '../packages/release/src/preconditions';
import { releaseProbeParent } from '../packages/release/src/probe-dir';
import {
  imagesWithTag,
  findPrivatePackages,
  findUnavailablePackages,
  parseGhPages,
  IMAGE_NAMES,
  type FetchJson,
} from '../packages/release/src/registry';
import { parseFailedTasks, formatFailedTask, tasksNeverFinished, GATE_TURBO_ARGS } from '../packages/release/src/gate';
import { parseThirdPartyList } from '../packages/release/src/third-party';
import { RELEASE_PUBLIC_KEYS } from '../packages/core/src/release-keys';
import { releaseKeyRefusal, signedSums } from '../packages/release/src/release-key';
import {
  SHA256SUMS_NAME,
  SHA256SUMS_SIG_NAME,
  desktopArchiveNames,
  desktopPackRefusal,
  missingDesktopAssets,
  missingDesktopFiles,
  uploadFailureMessage,
  uploadUnconfirmedMessage,
} from '../packages/release/src/desktop-release';
import { INSTALL_FILES } from '../packages/release/src/images-list';
import { ATTACHED_AT_CREATE, digestFromInspect, dockerUploadsAfterCreate, dockerUploadFailureMessage, dockerUploadUnconfirmedMessage, MANUAL_FILE, missingDockerAssets, releaseImagesList, releaseImagesText, stageInstallFile } from '../packages/release/src/release-images';
import { IMAGES_NAME, IMAGES_SIG_NAME } from '../packages/core/src/release-signature';

const OWNER = 'Open-Laboratory-Data-Repository';
const REPO = 'openldr';
const DRY_RUN = process.argv.includes('--dry-run');
/** Where the pack writes `v<version>/` and the upload reads it, relative to the repo root. The pack
 *  gets it as `--out`, and resolves it against the repo root, where pnpm runs root scripts. */
const DESKTOP_OUT = 'dist/desktop';
/** Central management slice 5: where IMAGES, its signature and the install files are written
 *  (`v<version>/`) and uploaded from, relative to the repo root. */
const DOCKER_OUT = 'dist/docker';
/** The registry path build-and-push.sh pushes to (DOCKER_REGISTRY there). */
const IMAGE_REGISTRY = process.env.DOCKER_REGISTRY ?? 'ghcr.io/open-laboratory-data-repository';

// ⛔ Not the literal 'bash'. On Windows with WSL installed that is the WSL launcher,
// which cannot run these scripts — it stopped a release dead at step 7 with every
// precondition already green.
const BASH = resolveGitBash();

const repoRoot = fileURLToPath(new URL('../', import.meta.url));

/** Runs a command and returns its stdout.
 *
 *  stderr is PIPED on purpose. Node folds a child's stderr into the thrown error's message only
 *  when it is piped; left inherited (the execFileSync default) a failure arrives as a bare
 *  "Command failed: gh api ..." with the reason printed somewhere else. `tagExistsInRegistry`
 *  reads that message to tell a 404 from a 403, so an inherited stderr would blind it. */
function sh(cmd: string, args: string[]): string {
  return execFileSync(cmd, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  }).trim();
}

function run(cmd: string, args: string[]): void {
  console.log(`+ ${cmd} ${args.join(' ')}`);
  if (!DRY_RUN) execFileSync(cmd, args, { cwd: repoRoot, stdio: 'inherit' });
}

/** Runs pnpm, prints its output as it arrives, AND returns that output with the exit code.
 *
 *  The gate needs both: the operator has to watch a seven-minute run, and `gateGreen` has to
 *  read which packages turbo said failed. Inheriting the streams gives the first and not the
 *  second, so this tees them instead.
 *
 *  ⛔ Windows needs `shell: true`. pnpm is a .cmd shim, and measured 2026-08-17 on node v24.6.0:
 *  execFileSync('pnpm', …) fails ENOENT and execFileSync('pnpm.cmd', …) fails EINVAL — Node
 *  refuses to spawn a .cmd directly since the 2024 argument-injection fix. Without this the gate
 *  would "fail" instantly on every Windows run and the release would refuse for a reason that
 *  has nothing to do with the tests. Args are literals or a package name `parseFailedTasks`
 *  matched against a package-name pattern, never raw operator input, so the concatenation the
 *  shell option performs has nothing to inject. */
function pnpm(args: string[]): Promise<{ code: number; output: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn('pnpm', args, {
      cwd: repoRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
    });
    let output = '';
    for (const [stream, sink] of [
      [child.stdout, process.stdout],
      [child.stderr, process.stderr],
    ] as const) {
      stream.setEncoding('utf8');
      stream.on('data', (chunk: string) => {
        output += chunk;
        sink.write(chunk);
      });
    }
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? 1, output }));
  });
}

/** A repo-root-relative path bash will accept.
 *
 *  mkdtempSync hands back `C:\Users\…` on Windows and Git Bash reads the backslashes as escapes.
 *  Forward slashes work in both shells. */
function toBashPath(p: string): string {
  return p.replace(/\\/g, '/');
}

/** Reads a GitHub API path, EVERY page of it, and returns parsed JSON.
 *
 *  `registry.ts` does not paginate on purpose — it consumes whatever the caller hands it, which
 *  is what makes it testable with a plain fake. Paging is therefore this function's job.
 *
 *  Measured 2026-08-17 against openldr-api's /versions endpoint:
 *    gh api …/versions                          --jq length -> 30
 *    gh api --paginate …/versions?per_page=100  --jq length -> 59
 *  An unpaged read sees half the registry. `tagExistsInRegistry` would then report a published
 *  tag as absent and permit the overwrite it exists to prevent — the exact fail-open direction.
 *
 *  per_page is appended to every path, including single-object ones. gh follows Link headers,
 *  an object response has none, and the extra query parameter is ignored (verified: the
 *  package endpoint still answers with visibility "public"). */
const ghJson: FetchJson = async (path) => {
  const url = `${path}${path.includes('?') ? '&' : '?'}per_page=100`;
  return parseGhPages(sh('gh', ['api', '--paginate', url]));
};

/** The newest release tag (vX.Y.Z), or null for the first release. rc and demo tags are skipped;
 *  `newestReleaseTag` decides, and is unit-tested. */
function newestTag(): string | null {
  const out = sh('git', ['tag', '--list', 'v*']);
  return newestReleaseTag(out ? out.split('\n') : []);
}

/** Green, or green on a lone re-run of exactly the tasks turbo said failed.
 *
 *  Gate failures here are usually timeouts under parallel load, not regressions — measured
 *  2026-08-17, @openldr/forms store.test.ts took 41672ms under turbo and 752ms alone. Refusing
 *  on the first non-zero exit would block releases at random. A real failure still refuses:
 *  every isolated re-run has to pass too.
 *
 *  ⛔ The operator does not name the package to retry, and never did have the right to. The
 *  name is read out of turbo's own summary. The env var this replaced was never checked against
 *  what actually failed, and `pnpm --filter <typo> test` EXITS 0 — measured 2026-08-17,
 *  `pnpm --filter @openldr/does-not-exist test` -> exit 0 — so one mistyped character turned a
 *  regression into "passes alone" and shipped five images off a red tree.
 *
 *  --fail-if-no-match makes that impossible a second way: measured on pnpm 11.13.0, the same
 *  filter exits 1 with it and 0 without. */
async function gateGreen(): Promise<boolean> {
  // Why typecheck, --force, --continue and --concurrency=2: see GATE_TURBO_ARGS.
  //
  // ⚠ The five releases before --concurrency=4 passed at the default only because 29 to 33 of the
  // 35 tasks came from cache, so almost nothing ran concurrently. That is luck, not evidence, and
  // it runs out on exactly the release that changes the most packages. The retry loop below would
  // have caught it, but a release should not depend on its own recovery path.
  const gate = await pnpm([...GATE_TURBO_ARGS]);
  if (gate.code === 0) return true;

  const failed = parseFailedTasks(gate.output);
  if (failed.length === 0) {
    console.error('\ngate failed and no "Failed:" line could be read from turbo’s output.');
    console.error('an unreadable failure is not a timeout — refusing.');
    return false;
  }

  // A retry vouches only for the tasks it re-runs. One that never finished is in no list.
  const unfinished = tasksNeverFinished(gate.output, failed.length);
  if (unfinished === null || unfinished !== 0) {
    console.error(
      unfinished === null
        ? '\ngate failed and turbo’s "Tasks:" summary could not be read — refusing.'
        : `\ngate failed and ${unfinished} task(s) neither passed nor failed — they never finished, refusing.`,
    );
    return false;
  }

  const names = failed.map(formatFailedTask).join(', ');
  console.warn(`\ngate failed — re-running ${names} alone to tell a timeout from a regression`);
  for (const t of failed) {
    const retry = await pnpm(['--filter', t.pkg, '--fail-if-no-match', 'run', t.task]);
    if (retry.code !== 0) {
      console.error(`\n${formatFailedTask(t)} fails alone too — that is a regression, not a load timeout`);
      return false;
    }
  }
  console.warn(`\n${names} pass alone — treating the turbo failure as a load timeout`);
  return true;
}

/** Prove the manifest the release just uploaded is actually readable, and says what it should.
 *
 *  ⛔ The DIRECT asset URL, never `releases/latest/download/…`. Measured 2026-08-19 and 08-20: the
 *  direct URL was correct immediately every time, while the `latest` alias served the PREVIOUS
 *  release's manifest for over ten minutes after v0.1.3. This runs AFTER the tag is public, so
 *  gating on the alias would fail a release that is already released.
 *
 *  Closes a real gap: nothing else checks that this file is readable, and a broken asset silently
 *  disables the update check on every install in the field while the release reports success.
 *
 *  Returns null when the manifest is right, or the text to print when it is not. It does not exit:
 *  the desktop upload can fail too, and the caller cleans up once and prints both. On a failure
 *  the caller keeps the folder that holds `manifestPath`, the only copy, so the printed command
 *  names it in full. */
async function verifyPublishedManifest(version: string, manifestPath: string): Promise<string | null> {
  const url = `https://github.com/${OWNER}/${REPO}/releases/download/v${version}/latest.json`;
  let problem = '';
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      // ⛔ The timeout is not optional. Node's fetch has no default request timeout, so a
      // connection GitHub accepts and then leaves silent never settles. This step runs after the
      // tag and release are already public, so a hang here means the release never finishes, with
      // no output and nothing to tell it apart from a slow network. The retry loop already treats
      // an abort as a failed attempt, so it just retries.
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const manifest = parseReleaseManifest(JSON.parse(await res.text()));
      if (!manifest) throw new Error('the asset is not a valid release manifest');
      if (manifest.version !== version) throw new Error(`the asset names ${manifest.version}`);
      console.log(`published manifest verified: ${url}`);
      return null;
    } catch (err) {
      problem = err instanceof Error ? err.message : String(err);
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
  // ⛔ No rollback here, unlike step 10. The images are public and :latest has already moved, so
  // deleting the tag would remove the record and leave the artifacts. A loud failure naming the
  // fix is more honest than a rollback that undoes the wrong half. Do not "fix" this later.
  return [
    `⛔ the release published, but its latest.json is not readable: ${problem}`,
    `  ${url}`,
    'Every install polls this file, so update checks stay broken until it is fixed.',
    'The tag is NOT rolled back: the images are already public, so deleting it would',
    'remove the record and leave the artifacts. Re-upload the asset instead:',
    `  gh release upload v${version} "${manifestPath}" --clobber`,
  ].join('\n');
}

/** Carry out a cleanup plan for the step-9 scratch directory. `cleanupPlan` decides; this acts.
 *
 *  ⛔ Best-effort, and it must stay that way. On the success path the tag and the GitHub release
 *  are already public and irreversible. A teardown that exited non-zero would report a published
 *  release as failed, which is the opposite of the truth. So every step warns and carries on.
 *
 *  This replaced `repollVerificationStack`, which restarted the verification API so its update
 *  check would re-read the new release. Its own comment called it cosmetic, useful only to someone
 *  inspecting the stack afterwards. With the stack torn down straight after, it was a restart that
 *  was immediately undone. */
function cleanUp(probeDir: string, plan: CleanupPlan): void {
  if (plan.teardownStack) {
    try {
      execFileSync('docker', ['compose', 'down', '-v'], { cwd: probeDir, stdio: 'inherit' });
      console.log('verification stack removed');
    } catch (err) {
      console.warn(`could not remove the verification stack, harmless to the release: ${err instanceof Error ? err.message : String(err)}`);
      console.warn(`  remove it by hand with: ${teardownCommand(probeDir)}`);
      // Keep the directory: it holds the compose file the operator needs to run that command.
      return;
    }
  }
  if (plan.removeDir) {
    try {
      rmSync(probeDir, { recursive: true, force: true });
      console.log(`removed ${probeDir}`);
    } catch (err) {
      console.warn(`could not remove ${probeDir}, harmless to the release: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

/** Tell the operator how to clean up a verification stack kept after a failure. */
function reportKeptStack(probeDir: string): void {
  console.error(`the verification stack is still running in ${probeDir} — its logs are the evidence.`);
  console.error(`when you are done with it: ${teardownCommand(probeDir)}`);
}

async function main(): Promise<void> {
  const version = String(
    (JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as { version?: unknown }).version,
  );
  // ⛔ `newestTag()` must be read AFTER the fetch below, not before. It reads local tags, and the
  // "version is not newer than the last tag" refusal depends on it. Unfetched, an operator whose
  // origin already carries v0.2.0 sees only v0.1.0 locally, the refusal never fires, and 0.1.5
  // publishes on top of 0.2.0. `gitTagExists` and the registry check do not cover this — both
  // test equality, not ordering.
  //
  // `origin/main...main` reads a LOCAL tracking ref. Without a fetch it holds whatever the last
  // fetch left there, so an operator who has not fetched gets 0<TAB>0 — "synced" — while origin
  // is ahead.
  //
  // This runs under --dry-run too, and uses sh() rather than run() to make sure of it. Fetching
  // is read-only — it moves no local branch and touches no working tree — and a dry run whose
  // whole job is checking preconditions must not check this one against a stale ref.
  // The first thing a release does: refuse a host that cannot build the desktop packages, before
  // the fetch and before the minutes-long gate. A dry run refuses too. This is the only check;
  // the platform cannot change while the script runs.
  const packRefusal = desktopPackRefusal(process.platform);
  if (packRefusal !== null) {
    console.error(`refusing to release: ${packRefusal}`);
    process.exit(1);
  }
  // Central management slice 4: an installed copy trusts only releases whose SHA256SUMS is signed
  // with a key it pins. Checked before anything is fetched, built or pushed. A dry run refuses too.
  const keyRefusal = releaseKeyRefusal({ keyFile: process.env.OPENLDR_RELEASE_KEY_FILE, read: (p) => readFileSync(p), trusted: RELEASE_PUBLIC_KEYS });
  if (keyRefusal !== null) {
    console.error(`refusing to release: ${keyRefusal}`);
    process.exit(1);
  }

  console.log('+ git fetch origin');
  sh('git', ['fetch', 'origin', '--tags']);

  const lastTag = newestTag();
  console.log(`releasing ${version}${lastTag ? ` (last tag ${lastTag})` : ' (first release)'}`);

  const facts: ReleaseFacts = {
    version,
    lastTag,
    treeClean: sh('git', ['status', '--porcelain']) === '',
    branch: sh('git', ['rev-parse', '--abbrev-ref', 'HEAD']),
    syncedWithOrigin: sh('git', ['rev-list', '--left-right', '--count', 'origin/main...main']) === '0\t0',
    gitTagExists: sh('git', ['tag', '--list', `v${version}`]) !== '',
    // ⛔ All SIX images, not openldr-api alone. build-and-push.sh pushes them in a loop, so a
    // run that died part-way — or a hand push — leaves the tag on some images and not others.
    // Probing one of them reported the version free and the next run silently overwrote the
    // rest. The refusal names which images are already published so the operator can act.
    registryTagImages: await imagesWithTag(ghJson, OWNER, IMAGE_NAMES, version),
    changelogCommitted: sh('git', ['status', '--porcelain', 'apps/web/src/landing/changelog.json']) === '',
    gateGreen: await gateGreen(),
    thirdPartyUnavailable: await findUnavailablePackages(
      ghJson, OWNER,
      parseThirdPartyList(readFileSync(join(repoRoot, 'deploy/third-party-images.json'), 'utf8')).images.map((i) => i.name),
    ),
  };

  const refusals = evaluatePreconditions(facts);
  if (refusals.length > 0) {
    console.error('\nrefusing to release:');
    for (const r of refusals) console.error(`  - ${r}`);
    process.exit(1);
  }
  console.log('preconditions clear\n');

  // The desktop packages are built and checked here, before step 7 pushes anything. A failure
  // stops the release while the same version can still be run again. The pack checks each
  // archive's entries itself and exits non-zero on a problem. A dry run prints both commands.
  // `--out` names the folder the upload reads from, so the two cannot drift apart.
  const packDir = join(repoRoot, DESKTOP_OUT, `v${version}`);
  try {
    run('pnpm', ['turbo', 'run', 'build', '--filter=@openldr/studio', '--filter=@openldr/standalone', '--filter=@openldr/desktop']);
    run('pnpm', ['pack:desktop', 'all', '--out', DESKTOP_OUT]);
  } catch (err) {
    console.error(`\nthe desktop packages could not be built: ${err instanceof Error ? err.message : String(err)}`);
    console.error('nothing was pushed, so the same version can be run again once the cause is fixed.');
    process.exit(1);
  }
  // The upload after the release reads these four files. One missing now would be found only
  // once the release is public. Skipped under --dry-run: nothing was packed.
  if (DRY_RUN) {
    console.log(`+ (dry run) skipping the check of ${packDir}, nothing was packed`);
  } else {
    let onDisk: string[] = [];
    try {
      onDisk = readdirSync(packDir);
    } catch {
      // No folder: every file counts as missing, and the message below names them.
    }
    // Sign SHA256SUMS now, before the check below counts the signature among the files.
    if (onDisk.includes(SHA256SUMS_NAME)) {
      try {
        const sums = readFileSync(join(packDir, SHA256SUMS_NAME));
        const sig = signedSums(sums, readFileSync(process.env.OPENLDR_RELEASE_KEY_FILE as string), RELEASE_PUBLIC_KEYS);
        writeFileSync(join(packDir, SHA256SUMS_SIG_NAME), `${sig}\n`);
        onDisk = readdirSync(packDir);
        console.log(`signed ${SHA256SUMS_NAME} -> ${SHA256SUMS_SIG_NAME}`);
      } catch (err) {
        console.error(`\n${SHA256SUMS_NAME} could not be signed: ${err instanceof Error ? err.message : String(err)}`);
        console.error('nothing was pushed, so the same version can be run again once the cause is fixed.');
        process.exit(1);
      }
    }
    const notPacked = missingDesktopFiles(version, onDisk);
    if (notPacked.length > 0) {
      console.error(`\nthe pack finished, but ${packDir} lacks: ${notPacked.join(', ')}`);
      console.error('nothing was pushed, so the same version can be run again once the cause is fixed.');
      process.exit(1);
    }
  }

  // 7. Build and push all six images. This also tags :<version> alongside :latest.
  run(BASH, ['scripts/build-and-push.sh', '--tag', 'latest']);

  // 7b. Central management slice 5: IMAGES for Docker installs. The digests exist only now that
  // the images are pushed. Written, read back and signed before step 10, so a failure here leaves
  // no tag and no lab ever sees a release without it. A dry run pushed nothing, so it has no
  // digests and skips this.
  const dockerDir = join(repoRoot, DOCKER_OUT, `v${version}`);
  if (DRY_RUN) {
    console.log('+ (dry run) skipping IMAGES: nothing was pushed, so there are no digests to list');
  } else {
    try {
      mkdirSync(dockerDir, { recursive: true });
      const digests: Record<string, string> = {};
      for (const name of IMAGE_NAMES) {
        digests[name] = digestFromInspect(sh('docker', ['buildx', 'imagetools', 'inspect', `${IMAGE_REGISTRY}/${name}:${version}`, '--format', '{{json .Manifest}}']));
      }
      const hashes: Record<string, string> = {};
      for (const f of INSTALL_FILES) {
        // One read: the hash is of the very bytes staged for upload (Codex #765).
        hashes[f.asset] = stageInstallFile(join(repoRoot, f.source), join(dockerDir, f.asset));
      }
      const manualPath = join(repoRoot, MANUAL_FILE);
      const manual = existsSync(manualPath) ? readFileSync(manualPath, 'utf8') : null;
      const text = releaseImagesText(releaseImagesList(version, digests, hashes, manual));
      writeFileSync(join(dockerDir, IMAGES_NAME), text);
      const sig = signedSums(Buffer.from(text), readFileSync(process.env.OPENLDR_RELEASE_KEY_FILE as string), RELEASE_PUBLIC_KEYS);
      writeFileSync(join(dockerDir, IMAGES_SIG_NAME), `${sig}\n`);
      console.log(`wrote and signed ${IMAGES_NAME}${manual?.trim() ? ' (marked: update by hand)' : ''}`);
    } catch (err) {
      console.error(`\n${IMAGES_NAME} could not be written: ${err instanceof Error ? err.message : String(err)}`);
      // The images are pushed, so the registry precondition refuses this version on a re-run.
      console.error(`no tag was made, but the ${IMAGE_NAMES.length} images at :${version} are pushed, so a re-run refuses on the registry check.`);
      console.error('bump the version, or (only if this version was never announced) re-push by hand with');
      console.error('  bash scripts/build-and-push.sh --allow-overwrite');
      process.exit(1);
    }
  }

  // 8. CHECK every package is public. One private image 401s and aborts the whole pull.
  //
  // ⛔ There is NO API to set container package visibility. Measured 2026-08-17:
  //   gh api --method PATCH orgs/<org>/packages/container/openldr-api -f visibility=public
  //   -> 404 Not Found        (visibility unchanged; the endpoint does not exist)
  // Visibility is changed only in the web UI, at the package's settings page — so this step
  // VERIFIES and refuses, and the operator does the fixing. The read-back was always the
  // load-bearing half.
  //
  // Skipped under --dry-run: the images have not been pushed, so a first-release package would
  // not exist yet and the read would throw on a package that a real run would have just created.
  if (DRY_RUN) {
    console.log('+ (dry run) skipping the package-visibility check — nothing was pushed to check');
  } else {
    const stillPrivate = await findPrivatePackages(ghJson, OWNER, IMAGE_NAMES);
    if (stillPrivate.length > 0) {
      console.error(`\nnot public: ${stillPrivate.join(', ')}`);
      console.error('a single private image 401s and aborts the entire docker compose pull.');
      console.error('no tag was created. Make each one public at:');
      for (const image of stillPrivate) {
        console.error(`  https://github.com/orgs/${OWNER}/packages/container/${image}/settings`);
      }
      console.error('then re-run.');
      process.exit(1);
    }
    console.log(`all ${IMAGE_NAMES.length} packages confirmed public`);
  }

  // 9. Verify by pulling the published tag into a clean directory.
  //
  // ⛔ --require-ready is what makes this step a check at all. install.sh's readiness wait is
  // non-fatal by default — it prints `! api still starting` and exits 0 — so without the flag
  // this step read the exit code of a script that cannot fail, and an API that crash-loops on a
  // bad migration would have been tagged and published behind a wall of warnings.
  //
  // The stack it starts runs on ports 80/443. A failed release KEEPS it, because its logs are the
  // evidence when verification fails (see RELEASE.md). A finished release or a dry run removes it
  // at the end: `cleanupPlan` decides which, `cleanUp` acts.
  // Under the home directory, not /tmp: Docker Desktop does not share /tmp. See releaseProbeParent.
  const probeParent = releaseProbeParent(homedir());
  mkdirSync(probeParent, { recursive: true });
  const probe = mkdtempSync(join(probeParent, 'openldr-release-'));
  try {
    // --auth local: without it the installer asks which sign-in to use whenever it has a
    // terminal, and this step would wait on that question. local is what a new install gets.
    run(BASH, ['install/install.sh', '--dir', toBashPath(probe), '--version', version, '--require-ready', '--auth', 'local']);
  } catch (err) {
    reportKeptStack(probe);
    throw err;
  }
  console.log(`verification install completed in ${probe}`);

  // 10. Only now is the release real: tag, push, publish.
  const manifest = buildReleaseManifest({
    version,
    releasedAt: new Date().toISOString().slice(0, 10),
    owner: OWNER,
    repo: REPO,
  });
  const manifestPath = join(probe, 'latest.json');
  console.log(`+ write ${manifestPath}`);
  if (!DRY_RUN) writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  // ⛔ Three irreversible commands, not one. `git tag` then `git push` then `gh release create`:
  // if the last one fails — asset upload, network, rate limit — a PUBLIC tag exists with no
  // release and no latest.json, and every re-run then refuses forever on gitTagExists. That is
  // exactly the half-release the "tag last" design exists to prevent, so the tag is unwound.
  //
  // Deletion is ordered remote-then-local: the remote tag is the one labs and the releases page
  // can see. If a rollback step itself fails the operator is told the exact commands, because at
  // that point only a human can finish it.
  let taggedLocally = false;
  let pushedToOrigin = false;
  try {
    run('git', ['tag', `v${version}`]);
    taggedLocally = !DRY_RUN;
    run('git', ['push', 'origin', `v${version}`]);
    pushedToOrigin = !DRY_RUN;
    run('gh', [
      'release',
      'create',
      `v${version}`,
      '--generate-notes',
      manifestPath,
      // The staged copies IMAGES hashes, not the repo files. A dry run staged nothing.
      ...ATTACHED_AT_CREATE.map((name) => (DRY_RUN ? `deploy/install/${name}` : join(dockerDir, name))),
    ]);
  } catch (err) {
    console.error(`\nrelease of v${version} failed: ${err instanceof Error ? err.message : String(err)}`);
    const rolledBack: string[] = [];
    const stuck: string[] = [];
    // ⛔ Ask the REMOTE, do not trust `pushedToOrigin`. `git push` can update the ref
    // server-side and then die reading the response (RPC failed / early EOF), leaving the flag
    // false while a public tag exists. Ctrl-C between the push and `gh release create` does the
    // same — execFileSync inherits the signal, so this catch may not even run. A stale `false`
    // there would skip the remote delete AND print "no tag survives", which is the opposite of
    // the truth. Asking costs one network round-trip on a path that has already failed.
    let onOrigin = pushedToOrigin;
    if (!DRY_RUN) {
      try {
        onOrigin = sh('git', ['ls-remote', '--tags', 'origin', `refs/tags/v${version}`]) !== '';
      } catch {
        // Cannot reach origin to ask. Assume the worst — a tag we cannot see is still a tag.
        onOrigin = true;
      }
    }
    if (onOrigin) {
      try {
        run('git', ['push', 'origin', '--delete', `v${version}`]);
        rolledBack.push('the tag on origin');
      } catch {
        stuck.push(`git push origin --delete v${version}`);
      }
    }
    if (taggedLocally) {
      try {
        run('git', ['tag', '--delete', `v${version}`]);
        rolledBack.push('the local tag');
      } catch {
        stuck.push(`git tag --delete v${version}`);
      }
    }
    console.error(
      rolledBack.length > 0 ? `rolled back: ${rolledBack.join(' and ')}` : 'nothing to roll back — no tag was created',
    );
    if (stuck.length > 0) {
      console.error('⛔ rollback did not finish. Run these by hand before retrying:');
      for (const cmd of stuck) console.error(`  ${cmd}`);
    } else {
      console.error(`no v${version} tag survives, so this release can be re-run once the cause is fixed.`);
    }
    // The images ARE pushed by this point — step 7 ran. So the registry precondition will now
    // refuse this same version on the next run, and `pnpm release` has no way past it.
    console.error(`the ${IMAGE_NAMES.length} images at :${version} were already pushed, so a re-run refuses on the registry check.`);
    console.error('bump the version, or — only if this tag was never announced — re-push by hand with');
    console.error('  bash scripts/build-and-push.sh --allow-overwrite');
    reportKeptStack(probe);
    process.exit(1);
  }

  // 11. Upload the desktop packages the pack wrote before step 7, then read the release back.
  //
  // ⛔ Outside the step-10 `try` on purpose. The release is public now, so a failed upload must
  // not unwind the tag. It is reported with the command to finish by hand, like the manifest.
  // The read-back is what counts, not the upload's exit code: only an asset in the "uploaded"
  // state is on the release. `sh()` runs even in a dry run, so the read-back is guarded.
  //
  // SHA256SUMS and its signature go first, in their own call, and the archives only once they are up. The install
  // script picks the newest release that lists an archive for its system and then needs
  // SHA256SUMS. gh may send the files of one call in any order, so with one call a listed archive
  // could have no SHA256SUMS beside it, and a person's install would fail on that release.
  const failures: string[] = [];
  const tag = `v${version}`;
  const uploadPath = (name: string): string => `${DESKTOP_OUT}/${tag}/${name}`;
  try {
    run('gh', ['release', 'upload', tag, uploadPath(SHA256SUMS_NAME), uploadPath(SHA256SUMS_SIG_NAME)]);
    try {
      run('gh', ['release', 'upload', tag, ...desktopArchiveNames(version).map(uploadPath)]);
    } catch (err) {
      console.error(`gh release upload of the archives failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    // Slice 5: the Docker install files, then IMAGES and its signature, in their own call so a
    // Docker install never finds IMAGES before the files it lists.
    try {
      const dockerPath = (name: string): string => `${DOCKER_OUT}/${tag}/${name}`;
      const names = dockerUploadsAfterCreate();
      run('gh', ['release', 'upload', tag, ...names.slice(0, -2).map(dockerPath)]);
      run('gh', ['release', 'upload', tag, ...names.slice(-2).map(dockerPath)]);
    } catch (err) {
      console.error(`gh release upload of the Docker files failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  } catch (err) {
    console.error(`gh release upload of ${SHA256SUMS_NAME} and ${SHA256SUMS_SIG_NAME} failed, so the archives were not sent: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!DRY_RUN) {
    try {
      const published = sh('gh', ['release', 'view', tag, '--json', 'assets', '--jq', '.assets[] | select(.state == "uploaded") | .name']).split('\n');
      const missing = missingDesktopAssets(version, published);
      if (missing.length > 0) failures.push(uploadFailureMessage(version, missing, DESKTOP_OUT));
      const missingDocker = missingDockerAssets(published);
      if (missingDocker.length > 0) failures.push(dockerUploadFailureMessage(version, missingDocker, DOCKER_OUT));
    } catch (err) {
      // Cannot read the release back, so nobody knows which files arrived. The message says so and
      // gives the commands for all four.
      console.error(`could not read the assets of ${tag}: ${err instanceof Error ? err.message : String(err)}`);
      failures.push(uploadUnconfirmedMessage(version, DESKTOP_OUT));
      failures.push(dockerUploadUnconfirmedMessage(version, DOCKER_OUT));
    }
  }

  // Skipped under --dry-run: nothing was published, so there is no asset to read.
  if (!DRY_RUN) {
    const manifestProblem = await verifyPublishedManifest(version, manifestPath);
    if (manifestProblem !== null) failures.push(manifestProblem);
  }

  // Last, after the upload: `latest.json` lives in `probe` and `gh release create` reads it from
  // there. A dry run started no stack, so this only removes the empty directory it left. It runs
  // after a failed upload or manifest check too: the release is public either way, and a stack
  // left on ports 80 and 443 would block the next release's verification install. Then
  // `cleanupPlan` keeps `probe`, because it holds latest.json and the printed command needs it.
  const outcome = failures.length > 0 ? 'released-check-failed' : 'released';
  cleanUp(probe, cleanupPlan({ dryRun: DRY_RUN, outcome }));

  if (failures.length > 0) {
    for (const failure of failures) console.error(`\n${failure}`);
    console.error(`\nkept ${probe}: it holds latest.json, the only copy. Remove it once the release is finished.`);
    process.exit(1);
  }

  console.log(`\nreleased ${version}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
