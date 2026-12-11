import { describe, it, expect, afterAll } from 'vitest';
import { resolveGitBash } from './git-bash';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  writeFileSync, readFileSync, mkdtempSync, mkdirSync, rmSync, chmodSync, existsSync, readdirSync, statSync, lstatSync, realpathSync,
  symlinkSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir, platform } from 'node:os';
import { pathToFileURL } from 'node:url';

const REPO = resolve(__dirname, '../../..');

/** Every temp dir the helpers below create, so afterAll can remove them.
 *
 *  ⛔ Nothing used to. Measured 2026-08-20: 1318 stale openldr-fakebin / openldr-fixture /
 *  openldr-install directories had piled up in the OS temp dir, one to two per test per run, going
 *  back weeks. The helpers hand back a command result or a file:// URL and never the path, so a
 *  caller cannot clean up after itself even if it wanted to. Tracking them here is the only place
 *  that can. */
const tempDirs: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) {
    // A leaked temp dir must never turn a green suite red. On Windows a fake bin can still be held
    // briefly by a just-exited child, and force already swallows a missing path.
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
});

/** `C:\tmp\bin` -> `/c/tmp/bin`.
 *
 *  bash splits PATH on ':'. A Windows path carries its own colon after the drive letter, so
 *  prepending one raw yields the two useless entries `C` and `\tmp\bin` — every stub silently
 *  misses and the real binary runs. On non-Windows this is a no-op. */
function toPosix(p: string): string {
  return p.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_m, d: string) => `/${d.toLowerCase()}`);
}
const RESOLVE_VERSION_LIB = join(REPO, 'install/lib/resolve-version.sh').replace(/\\/g, '/');
/** The version the guard checks — the same one build-and-push.sh reads from package.json. */
const VERSION = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')).version as string;

/**
 * Resolve a real `bash` binary to shell out to.
 *
 * On Windows, `bash` on PATH can resolve to `C:\WINDOWS\system32\bash.exe` — the WSL
 * launcher, not a POSIX shell you can pass `-c` scripts or shebang'd fixtures to. It fails
 * with `execvpe(/bin/bash) failed: No such file or directory` unless a WSL distro happens to
 * be installed. Git for Windows ships its own real bash; find that one explicitly instead of
 * trusting PATH order.
 */
const BASH = resolveGitBash();

interface FakeGh {
  /**
   * Tags this fake package has published. The fake `gh` serves them the way the real one
   * does: 30 per page unless the caller pages, and shaped by whichever `--jq` it was given.
   */
  tags?: string[];
  /** Canned stdout, for the failure-mode tests that do not care about tags. */
  stdout?: string;
  /** Text printed to stderr, e.g. what `gh api` prints when it fails. */
  stderr?: string;
  /** Exit code for the fake `gh`. Defaults to 0 (success). */
  exitCode?: number;
  /**
   * Exit code for the "can this token see the org's container packages at all" probe.
   * 0 (default) means yes, so a per-package 404 really does mean absent.
   */
  probeExitCode?: number;
}

/** Single-quote a string for embedding in the generated bash fake. */
function sq(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/**
 * Run build-and-push.sh with a fake `gh` AND a fake `docker` first on PATH, so no network,
 * token, or real image build is ever involved — even in push-mode tests that get past the
 * overwrite guard. The fake `docker` just echoes its argv and exits 0.
 *
 * The fake `gh` reproduces the two behaviours of the real one the guard depends on:
 *   1. a page holds 30 items — the rest are only reachable with `--paginate`
 *   2. `--jq` decides the output shape: a tag-per-line stream, or an `index()` scalar
 * Without (1) a fake would answer a single-page request as if it had seen every version,
 * which is exactly the bug the guard had.
 */
function buildAndPush(args: string[], gh: string | FakeGh): { code: number; out: string } {
  const opts: FakeGh = typeof gh === 'string' ? { stdout: gh } : gh;
  const bin = tempDir('openldr-fakebin-');

  const ghPath = join(bin, 'gh');
  const ghLines = [
    '#!/usr/bin/env bash',
    'args="$*"',
    '# The read:packages visibility probe is a different endpoint — answer it separately.',
    'case "$args" in',
    `  *package_type=container*) exit ${opts.probeExitCode ?? 0} ;;`,
    'esac',
  ];
  if (opts.stdout !== undefined) ghLines.push(`printf '%s\\n' ${sq(opts.stdout)}`);
  if (opts.stderr !== undefined) ghLines.push(`printf '%s\\n' ${sq(opts.stderr)} >&2`);
  if (opts.stdout !== undefined || opts.stderr !== undefined || opts.exitCode !== undefined) {
    ghLines.push(`exit ${opts.exitCode ?? 0}`);
  } else {
    ghLines.push(
      `TAGS=(${(opts.tags ?? []).map(sq).join(' ')})`,
      '# GitHub returns 30 items per response; only --paginate walks past the first page.',
      'case "$args" in',
      '  *--paginate*) ;;',
      '  *) TAGS=("${TAGS[@]:0:30}") ;;',
      'esac',
      'case "$args" in',
      "  *'index('*)",
      `    for t in "\${TAGS[@]}"; do if [ "$t" = ${sq(VERSION)} ]; then echo 0; exit 0; fi; done`,
      '    echo absent; exit 0 ;;',
      'esac',
      'for t in "${TAGS[@]}"; do echo "$t"; done',
      'exit 0',
    );
  }
  writeFileSync(ghPath, ghLines.join('\n') + '\n');
  chmodSync(ghPath, 0o755);

  const dockerPath = join(bin, 'docker');
  writeFileSync(dockerPath, `#!/usr/bin/env bash\necho "FAKE-DOCKER-CALLED-WITH: $*"\nexit 0\n`);
  chmodSync(dockerPath, 0o755);

  try {
    const out = execFileSync(BASH, [join(REPO, 'scripts/build-and-push.sh').replace(/\\/g, '/'), ...args], {
      cwd: REPO,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ''}` },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { code: 0, out };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return { code: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
}

describe('build-and-push.sh overwrite guard', () => {
  // The guard is the reason this change exists: a published version tag is immutable.
  it('refuses when the version tag is already published', () => {
    const r = buildAndPush(['--platform', 'linux/amd64'], { tags: [VERSION] });
    expect(r.code).not.toBe(0);
    expect(r.out).toMatch(/already published/i);
    expect(r.out).not.toMatch(/FAKE-DOCKER-CALLED-WITH/);
  });

  it('names --allow-overwrite in the refusal, so the escape hatch is discoverable', () => {
    expect(buildAndPush(['--platform', 'linux/amd64'], { tags: [VERSION] }).out).toMatch(/--allow-overwrite/);
  });

  it('does not fire on a dry run', () => {
    const r = buildAndPush(['--dry-run'], { tags: [VERSION] });
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/docker buildx build/);
  });

  // A published package that simply does not carry this version. This runs in real push mode:
  // --dry-run skips the whole guard block, so a dry run proves nothing about it. Reaching the
  // fake `docker` is the assertion that separates "the guard let it through" from "the script
  // died somewhere else and happened to exit 0".
  it('proceeds when the tag is absent', () => {
    const r = buildAndPush(['--platform', 'linux/amd64'], { tags: ['0.0.9', '0.0.8'] });
    expect(r.code).toBe(0);
    expect(r.out).not.toMatch(/already published/i);
    expect(r.out).toMatch(/FAKE-DOCKER-CALLED-WITH/);
  });

  // --no-push builds locally, so there is nothing to overwrite. The fake `gh` here WOULD report
  // the tag as published, so a guard that ran anyway would refuse.
  it('does not fire with --no-push, since nothing can be overwritten', () => {
    const r = buildAndPush(['--no-push'], { tags: [VERSION] });
    expect(r.code).toBe(0);
    expect(r.out).not.toMatch(/already published/i);
    expect(r.out).toMatch(/FAKE-DOCKER-CALLED-WITH/);
  });

  // The lookup must page. openldr-api gains a version per pushed manifest, plus buildx's
  // untagged per-arch and attestation manifests, so a published tag leaves page 1 within a few
  // releases. A single-page lookup then reports "absent" and the guard permits the overwrite.
  it('still refuses when the published tag is past the first page of versions', () => {
    const older = Array.from({ length: 35 }, (_, i) => `0.0.${i + 1}`);
    const r = buildAndPush(['--platform', 'linux/amd64'], { tags: [...older, VERSION, '0.0.99'] });
    expect(r.code).not.toBe(0);
    expect(r.out).toMatch(/already published/i);
    expect(r.out).not.toMatch(/FAKE-DOCKER-CALLED-WITH/);
  });

  // ⛔ The tag list must not be piped into grep. `set -o pipefail` is on, and `grep -q` exits on
  // the first match, killing the writer with SIGPIPE; pipefail then reports the whole pipeline
  // as failed, a found tag reads as absent, and the guard permits the overwrite. It only bites
  // once the list exceeds the 64 KB pipe buffer, so 35 tags cannot catch it — this needs enough
  // output to fill the buffer, with the match early so grep exits while the writer still has
  // plenty left to write.
  it('still refuses with a tag list larger than the pipe buffer, matched early', () => {
    const many = Array.from({ length: 20000 }, (_, i) => `0.0.${i + 1}`);
    const r = buildAndPush(['--platform', 'linux/amd64'], { tags: [VERSION, ...many] });
    expect(r.code).not.toBe(0);
    expect(r.out).toMatch(/already published/i);
    expect(r.out).not.toMatch(/FAKE-DOCKER-CALLED-WITH/);
  });

  // Whole-line match: 0.1.0 is a substring of 0.1.10, and a substring match would refuse to
  // publish 0.1.0 because some later 0.1.10 exists.
  it('does not treat a longer tag that contains this version as a match', () => {
    const r = buildAndPush(['--platform', 'linux/amd64'], { tags: [`${VERSION}1`, `x${VERSION}`] });
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/FAKE-DOCKER-CALLED-WITH/);
  });
});

describe('build-and-push.sh overwrite guard — gh failure handling', () => {
  // A 404 means the package does not exist yet: the tag is genuinely free (first release of a
  // new image). This must be a real push-mode run (not --dry-run, which skips the guard
  // entirely) so we can prove the script gets PAST the guard and reaches `docker buildx build`.
  // The fake `docker` on PATH makes that safe: no real image is ever built.
  it('treats a 404 from gh as "package does not exist yet" and proceeds', () => {
    const r = buildAndPush(['--platform', 'linux/amd64'], {
      exitCode: 1,
      stderr: 'gh: Not Found (HTTP 404)',
      probeExitCode: 0,
    });
    expect(r.code).toBe(0);
    expect(r.out).not.toMatch(/already published/i);
    expect(r.out).toMatch(/FAKE-DOCKER-CALLED-WITH/);
  });

  // GitHub also answers 404 for a package that EXISTS but is invisible to an under-scoped
  // token. "Absent" and "invisible" are then the same reply, so believing the 404 fails open.
  // Only a token that can list the org's container packages at all can be believed.
  it('fails closed when a 404 arrives and the token cannot list the org\'s packages', () => {
    const r = buildAndPush(['--platform', 'linux/amd64'], {
      exitCode: 1,
      stderr: 'gh: Not Found (HTTP 404)',
      probeExitCode: 1,
    });
    expect(r.code).not.toBe(0);
    expect(r.out).toMatch(/read:packages/);
    expect(r.out).not.toMatch(/FAKE-DOCKER-CALLED-WITH/);
  });

  // A 403 means we do not know whether the tag is published — the token just lacks
  // read:packages. An unknown must never be treated as "free": that is a silent guard disarm.
  it('fails closed on a 403 from gh, and names read:packages in the error', () => {
    const r = buildAndPush(['--platform', 'linux/amd64'], {
      exitCode: 1,
      stderr: 'gh: You need at least read:packages scope (HTTP 403)',
    });
    expect(r.code).not.toBe(0);
    expect(r.out).toMatch(/read:packages/);
    expect(r.out).not.toMatch(/FAKE-DOCKER-CALLED-WITH/);
  });
});

/**
 * Run install/install.sh with fake `docker`, `curl` and `openssl` on PATH, so nothing is
 * downloaded, no container starts, and the readiness probe can never succeed.
 *
 * The fake `curl` is the whole point: it SERVES the scaffold downloads (creating whatever `-o`
 * names) and FAILS every https://127.0.0.1 readiness probe. That is a stack that came up and
 * never became ready — the crash-looping-api case — without any container involved.
 *
 * Ports are deliberately high: install.sh refuses a fresh install when 80/443 are already
 * bound, and this test must not depend on what the machine is running.
 */
function installSh(
  args: string[],
  existingEnv?: string,
  extraEnv: Record<string, string> = {},
  /** Run in this install folder, as a second run does, and leave what is in it. */
  into?: string,
): { code: number; out: string; dir: string } {
  const bin = tempDir('openldr-fakebin-');
  const dir = into ?? join(tempDir('openldr-install-'), 'openldr');
  // A re-run: the installer adopts an .env it finds and never rewrites it whole.
  if (existingEnv !== undefined) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '.env'), existingEnv);
  }

  writeFileSync(
    join(bin, 'docker'),
    [
      '#!/usr/bin/env bash',
      // The preflight reads the Compose version. FAKE_COMPOSE_VERSION picks the answer.
      'if [ "$*" = "compose version --short" ]; then echo "${FAKE_COMPOSE_VERSION:-2.29.1}"; exit 0; fi',
      // FAKE_DOCKER_LOG keeps every call, even one whose output the installer sends to /dev/null.
      '[ -z "${FAKE_DOCKER_LOG:-}" ] || echo "$*" >> "$FAKE_DOCKER_LOG"',
      // FAKE_DOCKER_FAIL makes any call whose arguments contain it fail.
      'if [ -n "${FAKE_DOCKER_FAIL:-}" ]; then case "$*" in *"$FAKE_DOCKER_FAIL"*) echo "FAKE-DOCKER failed: $*" >&2; exit 1 ;; esac; fi',
      // A restore asks which volumes exist. FAKE_VOLUMES is the answer; none by default.
      // FAKE_PROJECT_LOG keeps each call with the COMPOSE_PROJECT_NAME it ran under.
      '[ -z "${FAKE_PROJECT_LOG:-}" ] || echo "[${COMPOSE_PROJECT_NAME:-}] $*" >> "$FAKE_PROJECT_LOG"',
      'if [ "${1:-}" = "volume" ] && [ "${2:-}" = "ls" ]; then echo "FAKE-DOCKER: $*" >&2; [ -z "${FAKE_VOLUME_LS_FAILS:-}" ] || exit 1; [ -z "${FAKE_VOLUMES:-}" ] || echo "$FAKE_VOLUMES"; exit 0; fi',
      'echo "FAKE-DOCKER: $*"',
      // The local-install summary asks the api container for a setup code. FAKE_SETUP_CODE_ERROR
      // makes that call fail: a log line on stdout, then the given reason on stderr, exit 1.
      'case "$*" in *"auth setup-code --json"*)',
      '  if [ -n "${FAKE_SETUP_CODE_ERROR:-}" ]; then echo "an earlier log line"; echo "$FAKE_SETUP_CODE_ERROR" >&2; echo "" >&2; exit 1; fi',
      '  echo \'{ "setupCode": "TEST-CODE-0001", "validForMinutes": 30 }\' ;;',
      'esac',
      'exit 0',
      '',
    ].join('\n'),
  );
  // ⛔ Second line of defence. If the fake `docker` ever stops being found on PATH — measured
  // once, an MSYS PATH entry starting `C:/` splits at the drive-letter colon and the real
  // docker wins — this test would quietly `compose up` a real stack on the host. An
  // unreachable DOCKER_HOST turns that into install.sh's "Docker daemon is not running"
  // refusal instead: loud, immediate, and nothing started. The fake ignores it.
  const env = { ...process.env, DOCKER_HOST: 'tcp://127.0.0.1:1' };
  writeFileSync(
    join(bin, 'curl'),
    [
      '#!/usr/bin/env bash',
      '# Readiness probes hit the loopback gateway. Fail them: services never come up.',
      'for a in "$@"; do case "$a" in *127.0.0.1*) exit 7 ;; esac; done',
      '# Everything else is a scaffold download. Create whatever -o names and succeed.',
      'out=""',
      'prev=""',
      'for a in "$@"; do if [ "$prev" = "-o" ]; then out="$a"; fi; prev="$a"; done',
      'if [ -n "$out" ]; then mkdir -p "$(dirname "$out")"; : > "$out"; fi',
      'exit 0',
      '',
    ].join('\n'),
  );
  // Cert generation is best-effort in install.sh (`|| true`); a failing openssl just warns.
  writeFileSync(join(bin, 'openssl'), '#!/usr/bin/env bash\nexit 1\n');
  // FAKE_UNAME answers `uname -s` (slice 5: self-update is for Linux hosts only).
  writeFileSync(join(bin, 'uname'), '#!/usr/bin/env bash\nif [ -n "${FAKE_UNAME:-}" ] && [ "${1:-}" = "-s" ]; then echo "$FAKE_UNAME"; exit 0; fi\nexec /usr/bin/uname "$@"\n');
  for (const f of ['docker', 'curl', 'openssl', 'uname']) chmodSync(join(bin, f), 0o755);

  try {
    const out = execFileSync(
      BASH,
      [
        join(REPO, 'install/install.sh').replace(/\\/g, '/'),
        '--dir', dir.replace(/\\/g, '/'),
        '--http-port', '18080',
        '--https-port', '18443',
        ...args,
      ],
      {
        cwd: REPO,
        encoding: 'utf8',
        env: {
          ...env,
          ...extraEnv,
          // ⛔ POSIX form, not `C:\...`. bash splits PATH on ':', and a Windows path splits at
          // its own drive-letter colon — `C:\tmp\bin` becomes the two entries `C` and `\tmp\bin`,
          // so the fake docker/curl are never found and the REAL ones run. Measured twice on this
          // branch: once it started real containers, once it hit raw.githubusercontent.com and
          // failed the gate on a 503 then a 429.
          PATH: `${toPosix(bin)}:${process.env.PATH ?? ''}`,
          // Belt and braces. Even if the PATH shim is defeated again, real curl then reads the
          // scaffold from this checkout instead of the network, so the gate never depends on
          // GitHub being up. install.sh defaults this to the public raw URL when unset.
          OPENLDR_REPO_RAW: `file:///${REPO.replace(/\\/g, '/')}`,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    return { code: 0, out, dir };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return { code: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}`, dir };
  }
}

describe('install.sh readiness gate', () => {
  // ⛔ The default MUST stay non-fatal. Real labs rely on a slow first boot leaving the stack
  // up. This is also the exact behaviour that made `pnpm release` step 9 a no-op, which is why
  // the flag below exists rather than a change of default.
  it('warns and exits 0 when readiness times out, with no flag', () => {
    const r = installSh(['--ready-timeout', '1']);
    // Proves the fake docker was the one called, so nothing real was started.
    expect(r.out).toMatch(/FAKE-DOCKER: compose .* up -d/);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/api still starting/);
    expect(r.out).toMatch(/OpenLDR is starting/);
  }, 60_000);

  it('exits non-zero on the same timeout with --require-ready', () => {
    const r = installSh(['--ready-timeout', '1', '--require-ready']);
    expect(r.out).toMatch(/FAKE-DOCKER: compose .* up -d/);
    expect(r.code).not.toBe(0);
    expect(r.out).toMatch(/--require-ready/);
    expect(r.out).toMatch(/did not become ready/i);
    // The containers stay up on purpose — their logs are the evidence.
    expect(r.out).toMatch(/still running/i);
  }, 60_000);

  // Both of these skip the readiness gate entirely, so --require-ready would exit 0 having
  // proven nothing — a vacuous pass is the failure mode this flag exists to remove.
  it('refuses --require-ready with a disabled readiness wait', () => {
    const r = installSh(['--ready-timeout', '0', '--require-ready']);
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/nothing to wait for/i);
  }, 60_000);

  it('refuses --require-ready with --no-start', () => {
    const r = installSh(['--require-ready', '--no-start']);
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/--no-start/);
  }, 60_000);
});

// `depends_on` with `required: false` needs Compose 2.20 or later. An older Compose refuses the
// file the installer writes, for Keycloak installs too.
/** A backup tar as `openldr backup export` writes it: one top folder named for the backup. */
function backupTar(o: { complete?: boolean; env?: string; databases?: string; dumps?: string[] } = {}): string {
  const root = tempDir('openldr-backup-');
  const top = join(root, '2026-12-11-020005');
  mkdirSync(join(top, 'install', 'config', 'trust'), { recursive: true });
  mkdirSync(join(top, 'storage'), { recursive: true });
  writeFileSync(join(top, 'install', '.env'), o.env ?? [
    'OPENLDR_VERSION=0.1.25', 'COMPOSE_PROJECT_NAME=oldsite-abcdef12', 'GATEWAY_HTTP_PORT=80', 'GATEWAY_HTTPS_PORT=443',
    'SERVER_NAME=localhost', 'AUTH_ADAPTER=local', 'POSTGRES_PASSWORD=p', 'SECRETS_ENCRYPTION_KEY=k', 'TARGET_STORE_ADAPTER=pg', '',
  ].join('\n'));
  writeFileSync(join(top, 'install', 'config', 'trust', 'ca.pem'), 'PEM');
  writeFileSync(join(top, 'globals.sql'), 'CREATE ROLE openldr;\nALTER ROLE openldr WITH SUPERUSER;\n');
  writeFileSync(join(top, 'databases.txt'), o.databases ?? 'openldr\nopenldr_target\n');
  for (const d of o.dumps ?? ['openldr', 'openldr_target']) writeFileSync(join(top, `${d}.dump`), d);
  writeFileSync(join(top, 'storage.txt'), '');
  writeFileSync(join(top, 'version.txt'), '0.1.25\n');
  if (o.complete !== false) writeFileSync(join(top, 'COMPLETE'), '');
  const tar = join(root, 'backup.tar');
  execFileSync('tar', ['-cf', tar, '-C', root, '2026-12-11-020005']);
  return tar.replace(/\\/g, '/');
}

describe('install.sh --restore', () => {
  it('refuses a backup with no COMPLETE file, before writing anything', () => {
    const r = installSh(['--restore', backupTar({ complete: false }), '--ready-timeout', '0']);
    expect(r.code).not.toBe(0);
    expect(r.out).toContain('is not a complete OpenLDR backup');
    expect(existsSync(r.dir)).toBe(false);
  }, 60_000);

  it('refuses a folder that is not empty', () => {
    const r = installSh(['--restore', backupTar(), '--ready-timeout', '0'], 'X=1\n');
    expect(r.code).not.toBe(0);
    expect(r.out).toContain('is not empty');
  }, 60_000);

  it('refuses --version, because the backup names its release', () => {
    const r = installSh(['--restore', backupTar(), '--version', '0.1.24', '--ready-timeout', '0']);
    expect(r.code).not.toBe(0);
    expect(r.out).toContain('cannot be used with --version');
  }, 60_000);

  it('refuses when Docker already has a database volume for this folder', () => {
    const r = installSh(['--restore', backupTar(), '--ready-timeout', '0'], undefined, { FAKE_VOLUMES: 'x_pgdata' });
    expect(r.code).not.toBe(0);
    expect(r.out).toContain('Docker already has a database volume');
    expect(r.out).not.toContain('pg_restore');
    // The folder now holds the restore's files, so "restore again" into it needs it emptied first.
    expect(r.out).toContain('then empty this folder and run the restore again');
  }, 60_000);

  it("writes the backup's .env with this folder's project name and puts the trust folder back", () => {
    const r = installSh(['--restore', backupTar(), '--ready-timeout', '0']);
    expect(r.code, r.out).toBe(0);
    const env = readFileSync(join(r.dir, '.env'), 'utf8');
    expect(env).toContain('OPENLDR_VERSION=0.1.25\n');
    expect(env).toContain('SECRETS_ENCRYPTION_KEY=k\n');
    expect(env).not.toContain('COMPOSE_PROJECT_NAME=oldsite-abcdef12');
    expect(env).toMatch(/^COMPOSE_PROJECT_NAME=openldr-[0-9a-f]{8}$/m);
    expect(readFileSync(join(r.dir, 'config', 'trust', 'ca.pem'), 'utf8')).toBe('PEM');
    expect(existsSync(join(r.dir, '.restore'))).toBe(false);
  }, 60_000);

  it('a drill: the ports given replace the backup\'s, so it can run beside the live install', () => {
    const r = installSh(['--restore', backupTar(), '--ready-timeout', '0']);
    expect(r.code, r.out).toBe(0);
    const env = readFileSync(join(r.dir, '.env'), 'utf8');
    expect(env).toContain('GATEWAY_HTTP_PORT=18080\n');
    expect(env).toContain('GATEWAY_HTTPS_PORT=18443\n');
    expect(env).not.toContain('GATEWAY_HTTP_PORT=80\n');
  }, 60_000);

  it('leaves the self-update helper off unless --self-update is given', () => {
    const env = ['OPENLDR_VERSION=0.1.25', 'COMPOSE_PROJECT_NAME=oldsite-abcdef12', 'AUTH_ADAPTER=local',
      'COMPOSE_FILE=docker-compose.yml:docker-compose.updater.yml', 'OPENLDR_INSTALL_DIR=/srv/old', ''].join('\n');
    const r = installSh(['--restore', backupTar({ env }), '--ready-timeout', '0'], undefined, { FAKE_UNAME: 'Linux' });
    expect(r.code, r.out).toBe(0);
    const out = readFileSync(join(r.dir, '.env'), 'utf8');
    expect(out).not.toContain('docker-compose.updater.yml');
    expect(r.out).toContain('re-run with --self-update');
  }, 60_000);

  it('restores the databases, then the stored files, then starts the rest', () => {
    const log = join(tempDir('openldr-dockerlog-'), 'calls.txt');
    const r = installSh(['--restore', backupTar(), '--ready-timeout', '0'], undefined, { FAKE_DOCKER_LOG: log });
    expect(r.code, r.out).toBe(0);
    const calls = readFileSync(log, 'utf8').split('\n').filter((l) => l.startsWith('compose'));
    const at = (needle: string) => calls.findIndex((l) => l.includes(needle));
    expect(at('up -d postgres')).toBeGreaterThan(-1);
    expect(at('psql')).toBeGreaterThan(at('up -d postgres'));
    expect(calls.filter((l) => l.includes('pg_restore --exit-on-error --create -U openldr -d postgres'))).toHaveLength(2);
    expect(at('DROP DATABASE IF EXISTS "openldr_target"')).toBeGreaterThan(-1);
    expect(at('up -d storage')).toBeGreaterThan(at('pg_restore'));
    expect(at('restore-objects.js')).toBeGreaterThan(at('up -d storage'));
    const lastUp = calls.map((l, i) => (/ up -d$/.test(l) ? i : -1)).filter((i) => i >= 0).at(-1)!;
    expect(lastUp).toBeGreaterThan(at('restore-objects.js'));
  }, 60_000);

  it("the release comes from the backup's version.txt, even when its .env says latest", () => {
    const env = ['OPENLDR_VERSION=latest', 'COMPOSE_PROJECT_NAME=oldsite-abcdef12', 'AUTH_ADAPTER=local', ''].join('\n');
    const r = installSh(['--restore', backupTar({ env }), '--ready-timeout', '0']);
    expect(r.code, r.out).toBe(0);
    expect(readFileSync(join(r.dir, '.env'), 'utf8')).toMatch(/^OPENLDR_VERSION=0\.1\.25$/m);
  }, 60_000);

  it('every compose call runs under the checked project, whatever COMPOSE_PROJECT_NAME the shell holds', () => {
    const log = join(tempDir('openldr-plog-'), 'log');
    const r = installSh(['--restore', backupTar(), '--ready-timeout', '0'], undefined, { FAKE_PROJECT_LOG: log, COMPOSE_PROJECT_NAME: 'livesite' });
    expect(r.code, r.out).toBe(0);
    const project = /^COMPOSE_PROJECT_NAME=(.*)$/m.exec(readFileSync(join(r.dir, '.env'), 'utf8'))![1];
    const compose = readFileSync(log, 'utf8').split('\n').filter((l) => l.includes('] compose '));
    expect(compose.length).toBeGreaterThan(3);
    for (const l of compose) expect(l.startsWith(`[${project}] `), l).toBe(true);
  }, 60_000);

  it('refuses when Docker cannot say which volumes exist, before starting anything', () => {
    const r = installSh(['--restore', backupTar(), '--ready-timeout', '0'], undefined, { FAKE_VOLUME_LS_FAILS: '1' });
    expect(r.code).not.toBe(0);
    expect(r.out).toContain('could not list the Docker volumes');
    expect(r.out).not.toMatch(/FAKE-DOCKER: compose .* up /);
  }, 60_000);

  it('refuses a backup whose databases.txt is empty or names a database with no dump, before writing anything', () => {
    for (const tar of [backupTar({ databases: '' }), backupTar({ dumps: ['openldr'] })]) {
      const r = installSh(['--restore', tar, '--ready-timeout', '0']);
      expect(r.code).not.toBe(0);
      expect(r.out).toMatch(/names no database|has no openldr_target\.dump/);
      expect(existsSync(join(r.dir, '.env'))).toBe(false);
    }
  }, 60_000);

  // Codex review 2, N4: a list missing a required database passed, because only the names given
  // were checked. The backup always writes openldr and openldr_target, and keycloak with that profile.
  it('refuses a databases.txt that misses a required database, names an unknown one, or names one twice', () => {
    const kc = ['OPENLDR_VERSION=0.1.25', 'COMPOSE_PROJECT_NAME=oldsite-abcdef12', 'AUTH_ADAPTER=keycloak', 'COMPOSE_PROFILES=keycloak', ''].join('\n');
    const cases: [string, string][] = [
      [backupTar({ databases: 'openldr\n', dumps: ['openldr'] }), 'does not name the openldr_target database'],
      [backupTar({ databases: 'openldr\nopenldr_target\nother\n', dumps: ['openldr', 'openldr_target', 'other'] }), 'names a database that is not allowed: other'],
      [backupTar({ databases: 'openldr\nopenldr_target\nopenldr\n' }), 'names the openldr database twice'],
      [backupTar({ env: kc }), 'does not name the keycloak database'],
      // Codex review 3: the writer strips quotes and trims entries, and AUTH_ADAPTER=keycloak alone
      // starts Keycloak too, so each of these still needs the keycloak dump.
      [backupTar({ env: kc.replace('COMPOSE_PROFILES=keycloak', 'COMPOSE_PROFILES="x, keycloak"') }), 'does not name the keycloak database'],
      [backupTar({ env: kc.replace('COMPOSE_PROFILES=keycloak\n', '') }), 'does not name the keycloak database'],
      [backupTar({ env: kc.replace('COMPOSE_PROFILES=keycloak\n', '').replace('AUTH_ADAPTER=keycloak', "AUTH_ADAPTER='keycloak'") }), 'does not name the keycloak database'],
      // Codex review 4: the same rule as the start decides it. No AUTH_ADAPTER line means keycloak, and
      // a quoted 'local' is not local to the start, so both need the keycloak dump.
      [backupTar({ env: kc.replace('COMPOSE_PROFILES=keycloak\n', '').replace('AUTH_ADAPTER=keycloak\n', '') }), 'does not name the keycloak database'],
      [backupTar({ env: kc.replace('COMPOSE_PROFILES=keycloak\n', '').replace('AUTH_ADAPTER=keycloak', 'AUTH_ADAPTER="local"') }), 'does not name the keycloak database'],
    ];
    for (const [tar, msg] of cases) {
      const r = installSh(['--restore', tar, '--ready-timeout', '0']);
      expect(r.code, r.out).not.toBe(0);
      expect(r.out).toContain(msg);
      expect(existsSync(r.dir)).toBe(false);
    }
  }, 60_000);

  // Codex review 5: install.sh keeps 'local ' as written, so it starts Keycloak for it. The backup
  // writer reads it the same way and writes the keycloak dump, and that backup restores.
  it("a backup whose AUTH_ADAPTER is 'local ' with a trailing space restores when it holds the keycloak dump", () => {
    const env = ['OPENLDR_VERSION=0.1.25', 'COMPOSE_PROJECT_NAME=oldsite-abcdef12', 'AUTH_ADAPTER=local ', 'POSTGRES_PASSWORD=p', 'SECRETS_ENCRYPTION_KEY=k', ''].join('\n');
    const r = installSh(['--restore', backupTar({ env, databases: 'keycloak\nopenldr\nopenldr_target\n', dumps: ['keycloak', 'openldr', 'openldr_target'] }), '--ready-timeout', '0']);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('Restoring backup');
  }, 60_000);

  // Live proof 2026-12-11: an early refusal left <dir>/.restore, the unpacked backup with the
  // install's keys, and the folder it made, so a re-run said "not empty" and nobody was told.
  it('an early refusal removes the unpacked backup and the folder it made, so a re-run can go ahead', () => {
    for (const tar of [backupTar({ dumps: ['openldr'] }), backupTar({ databases: '' })]) {
      const r = installSh(['--restore', tar, '--ready-timeout', '0']);
      expect(r.code).not.toBe(0);
      expect(existsSync(r.dir), r.out).toBe(false);
    }
  }, 60_000);

  it('an early refusal into a folder that already existed leaves the folder, empty', () => {
    const dir = join(tempDir('openldr-install-'), 'given');
    mkdirSync(dir);
    const r = installSh(['--restore', backupTar({ dumps: ['openldr'] }), '--ready-timeout', '0'], undefined, {}, dir);
    expect(r.code).not.toBe(0);
    expect(r.out).toContain('has no openldr_target.dump');
    expect(existsSync(dir)).toBe(true);
    expect(readdirSync(dir)).toEqual([]);
  }, 60_000);

  it('a restore that fails part way says how to clean up, and keeps .restore', () => {
    const r = installSh(['--restore', backupTar(), '--ready-timeout', '0'], undefined, { FAKE_DOCKER_FAIL: 'pg_restore' });
    expect(r.code).not.toBe(0);
    expect(r.out).toContain('could not restore the openldr database');
    // Codex review 2, N3b: the cleanup names the restore's project, so a COMPOSE_PROJECT_NAME in the
    // user's shell cannot point `down -v` at another install.
    expect(r.out).toMatch(/docker compose -p openldr-[0-9a-f]{8} down -v/);
    expect(r.out).not.toContain('docker compose down -v');
    expect(existsSync(join(r.dir, '.restore'))).toBe(true);
  }, 60_000);

  it('a plain re-run refuses a folder where a restore did not finish', () => {
    const failed = installSh(['--restore', backupTar(), '--ready-timeout', '0'], undefined, { FAKE_DOCKER_FAIL: 'pg_restore' });
    expect(failed.code).not.toBe(0);
    const r = installSh(['--ready-timeout', '0'], undefined, {}, failed.dir);
    expect(r.code).not.toBe(0);
    expect(r.out).toContain('a restore that did not finish');
    expect(r.out).toMatch(/docker compose -p openldr-[0-9a-f]{8} down -v/);
    expect(r.out).not.toContain('FAKE-DOCKER: compose up');
  }, 60_000);

  it('install.ps1 has -Restore with the same order (unproven: nothing here runs PowerShell)', () => {
    const ps1 = readFileSync(join(REPO, 'install/install.ps1'), 'utf8');
    expect(ps1).toContain("[string]$Restore = ''");
    expect(ps1).toContain("'^([^/]+)/COMPLETE$'");
    expect(ps1).toContain("Get-ProjectName $Dir");
    // The .env goes in before the installer reads an existing one, so the rest runs as a re-run.
    expect(ps1.indexOf("if ($Restore) {")).toBeLessThan(ps1.indexOf('$envExists = Test-Path $envPath'));
    const body = ps1.slice(ps1.indexOf('function Restore-Data'));
    const at = (needle: string) => body.indexOf(needle);
    expect(at('"up", "-d", "postgres"')).toBeGreaterThan(-1);
    expect(at("'CREATE ROLE openldr;'")).toBeGreaterThan(at('"up", "-d", "postgres"'));
    expect(at('"pg_restore", "--exit-on-error", "--create"')).toBeGreaterThan(at("'CREATE ROLE openldr;'"));
    expect(at('"up", "-d", "storage"')).toBeGreaterThan(at('"pg_restore"'));
    expect(at('restore-objects.js')).toBeGreaterThan(at('"up", "-d", "storage"'));
    expect(ps1).toContain('if ($restoreSrc) { Restore-Data $ComposeFiles }');
    // A drill: the ports given replace the backup's, and the self-update helper is left out.
    expect(ps1).toContain("$PSBoundParameters.ContainsKey('HttpPort')) { $restoreEnv = $restoreEnv -creplace '(?m)^GATEWAY_HTTP_PORT=");
    expect(ps1).toContain("$_ -ne 'docker-compose.updater.yml'");
    // The release from version.txt; a failed restore says how to clean up; a plain re-run refuses.
    expect(ps1).toContain("Join-Path $restoreSrc 'version.txt'");
    expect(ps1).toContain('docker compose -p $');
    expect(ps1).not.toContain('docker compose down -v');
    expect(ps1).toContain('a restore that did not finish');
    expect(ps1).toContain('does not name the');
    // Codex review 3: after Push-Location a relative -Dir resolves wrongly, so the cleanup lines in
    // Fail-Restore and Restore-Data use the project saved before it, not Get-ProjectName $Dir.
    const cleanup = ps1.slice(ps1.indexOf('function Fail-Restore'), ps1.indexOf('# Over TCP: while the image runs'));
    expect(cleanup).not.toContain('Get-ProjectName');
    expect(cleanup).not.toMatch(/down -v[.,]/);
    expect(ps1).toContain('function Get-EnvAuth');
    expect(ps1).toContain('Get-EnvAuth $restoreEnvText');
    expect(ps1).toContain('Get-EnvAuth $existingEnv');
    expect(ps1).toContain('twice');
    // The project is fixed for every compose call; the volume check fails closed; the database list is checked first.
    expect(ps1).toContain('$env:COMPOSE_PROJECT_NAME = $rdProject');
    expect(ps1).toContain('could not list the Docker volumes');
    expect(ps1).toContain('names no database');
    // An early refusal removes the unpacked backup and a folder it made; the volume clash says to empty it.
    expect(ps1).toContain('function Stop-Restore');
    expect(ps1).not.toMatch(/The backup has no \$f\."[^\n]*exit 1/);
    expect(ps1).toContain('then empty this folder and run the restore again');
  });
});

describe('install.sh Docker Compose version', () => {
  it('refuses 2.19.0 before writing anything', () => {
    const r = installSh(['--no-start'], undefined, { FAKE_COMPOSE_VERSION: '2.19.0' });
    expect(r.code).not.toBe(0);
    expect(r.out).toContain('Docker Compose 2.20 or later is needed. This machine has 2.19.0.');
    expect(existsSync(r.dir)).toBe(false);
  }, 60_000);

  it.each(['2.20.0', '5.4.0'])('accepts %s', (version) => {
    const r = installSh(['--no-start'], undefined, { FAKE_COMPOSE_VERSION: version });
    expect(r.code).toBe(0);
    expect(r.out).not.toMatch(/is needed/);
    expect(r.out).not.toMatch(/Could not read the Docker Compose version/);
    expect(existsSync(join(r.dir, '.env'))).toBe(true);
  }, 60_000);

  it('lets a version it cannot read through with a one-line warning', () => {
    const r = installSh(['--no-start'], undefined, { FAKE_COMPOSE_VERSION: 'not-a-version' });
    expect(r.code).toBe(0);
    const warnings = r.out.split('\n').filter((l) => l.includes('Could not read the Docker Compose version'));
    expect(warnings).toEqual(["⚠ Could not read the Docker Compose version ('not-a-version'). It needs 2.20 or later. Continuing."]);
    expect(existsSync(join(r.dir, '.env'))).toBe(true);
  }, 60_000);
});

describe('install.sh trusted certificates', () => {
  const OLD_DEFAULT = 'NODE_EXTRA_CA_CERTS=/etc/ssl/central-ca.pem';
  const trust = (dir: string, name: string): string => join(dir, 'config', 'trust', name);
  const central = (dir: string): string => join(dir, 'config', 'nginx', 'certs', 'central', 'fullchain.pem');
  /** An install folder as an older installer left it: an .env, and a central certificate file. */
  function oldInstall(envLine: string, centralCert: string): string {
    const dir = join(tempDir('openldr-install-'), 'openldr');
    mkdirSync(join(dir, 'config', 'nginx', 'certs', 'central'), { recursive: true });
    writeFileSync(join(dir, '.env'), `${ENV_BEFORE_LOCAL_SIGN_IN}${envLine}\n`);
    writeFileSync(central(dir), centralCert);
    return dir;
  }

  it('a fresh install gets the trust folder, an empty file and both settings', () => {
    const r = installSh(['--no-start']);
    expect(r.code).toBe(0);
    expect(readFileSync(trust(r.dir, 'ca.pem'), 'utf8')).toBe('');
    expect(existsSync(trust(r.dir, '.migrated'))).toBe(true);
    const env = readFileSync(join(r.dir, '.env'), 'utf8');
    expect(envValue(env, 'TRUSTED_CA_FILE')).toBe('/etc/openldr/trust/ca.pem');
    expect(envValue(env, 'NODE_EXTRA_CA_CERTS')).toBe('/etc/openldr/trust/ca.pem');
    // The group of the person who installs: the openldr wrapper runs the CLI as that person.
    expect(envValue(env, 'OPENLDR_TRUST_GID')).toBe(String(process.getgid?.()));
    // The old placeholder is still made: the compose file still mounts it.
    expect(readFileSync(central(r.dir), 'utf8')).toBe('');
  }, 60_000);

  it('an upgrade copies an old central certificate once and writes the marker', () => {
    const dir = oldInstall(OLD_DEFAULT, 'OLD CENTRAL CERTIFICATE\n');
    const r = installSh(['--no-start'], undefined, {}, dir);
    expect(r.code).toBe(0);
    expect(readFileSync(trust(dir, 'ca.pem'), 'utf8')).toBe('OLD CENTRAL CERTIFICATE\n');
    expect(existsSync(trust(dir, '.migrated'))).toBe(true);
    expect(readdirSync(join(dir, 'config', 'trust')).sort()).toEqual(['.migrated', 'ca.pem']);
    // The old file is left where it is.
    expect(readFileSync(central(dir), 'utf8')).toBe('OLD CENTRAL CERTIFICATE\n');
  }, 60_000);

  it('a second run after the last certificate was removed copies nothing', () => {
    const dir = oldInstall(OLD_DEFAULT, 'OLD CENTRAL CERTIFICATE\n');
    expect(installSh(['--no-start'], undefined, {}, dir).code).toBe(0);
    // The administrator removes the last certificate in Settings > Network. Empty is a real state.
    writeFileSync(trust(dir, 'ca.pem'), '');
    expect(installSh(['--no-start'], undefined, {}, dir).code).toBe(0);
    expect(readFileSync(trust(dir, 'ca.pem'), 'utf8')).toBe('');
  }, 120_000);

  it('a second run leaves certificates added since the first one', () => {
    const dir = oldInstall(OLD_DEFAULT, 'OLD CENTRAL CERTIFICATE\n');
    expect(installSh(['--no-start'], undefined, {}, dir).code).toBe(0);
    writeFileSync(trust(dir, 'ca.pem'), 'OLD CENTRAL CERTIFICATE\nADDED IN THE APP\n');
    expect(installSh(['--no-start'], undefined, {}, dir).code).toBe(0);
    expect(readFileSync(trust(dir, 'ca.pem'), 'utf8')).toBe('OLD CENTRAL CERTIFICATE\nADDED IN THE APP\n');
  }, 120_000);

  it('a run that stopped before the marker copies again', () => {
    const dir = oldInstall(OLD_DEFAULT, 'OLD CENTRAL CERTIFICATE\n');
    // As a run left it that stopped after making the folder and before the copy was in place.
    mkdirSync(join(dir, 'config', 'trust'), { recursive: true });
    writeFileSync(trust(dir, 'ca.pem'), '');
    expect(installSh(['--no-start'], undefined, {}, dir).code).toBe(0);
    expect(readFileSync(trust(dir, 'ca.pem'), 'utf8')).toBe('OLD CENTRAL CERTIFICATE\n');
    expect(existsSync(trust(dir, '.migrated'))).toBe(true);
  }, 60_000);

  it('an upgrade with an empty old file copies nothing, and still writes the marker', () => {
    const dir = oldInstall(OLD_DEFAULT, '');
    expect(installSh(['--no-start'], undefined, {}, dir).code).toBe(0);
    expect(readFileSync(trust(dir, 'ca.pem'), 'utf8')).toBe('');
    expect(existsSync(trust(dir, '.migrated'))).toBe(true);
    // A certificate put in the old file afterwards, as the old guide said, is not picked up.
    writeFileSync(central(dir), 'LATE\n');
    expect(installSh(['--no-start'], undefined, {}, dir).code).toBe(0);
    expect(readFileSync(trust(dir, 'ca.pem'), 'utf8')).toBe('');
  }, 120_000);

  it('moves the old default path in an existing .env to the new one', () => {
    const dir = oldInstall(OLD_DEFAULT, '');
    expect(installSh(['--no-start'], undefined, {}, dir).code).toBe(0);
    const env = readFileSync(join(dir, '.env'), 'utf8');
    expect(env.split('\n').filter((l) => l.startsWith('NODE_EXTRA_CA_CERTS='))).toEqual(['NODE_EXTRA_CA_CERTS=/etc/openldr/trust/ca.pem']);
    expect(env.split('\n').filter((l) => l.startsWith('TRUSTED_CA_FILE='))).toEqual(['TRUSTED_CA_FILE=/etc/openldr/trust/ca.pem']);
    expect(envValue(env, 'OPENLDR_TRUST_GID')).toBe(String(process.getgid?.()));
    // Every other line is as it was.
    for (const line of ENV_BEFORE_LOCAL_SIGN_IN.split('\n').filter(Boolean)) expect(env).toContain(`${line}\n`);
    // A third run changes nothing more.
    expect(installSh(['--no-start'], undefined, {}, dir).code).toBe(0);
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe(env);
  }, 120_000);

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('keeps the old path in .env when the trust folder cannot be written', () => {
    // Moving the path without the copy would start the api on an empty list and drop the central.
    const dir = oldInstall(OLD_DEFAULT, 'OLD CENTRAL CERTIFICATE\n');
    mkdirSync(join(dir, 'config', 'trust'), { recursive: true });
    chmodSync(join(dir, 'config', 'trust'), 0o555);
    try {
      const r = installSh(['--no-start'], undefined, {}, dir);
      expect(r.code).toBe(0);
      expect(r.out).toContain('Cannot write to');
      const env = readFileSync(join(dir, '.env'), 'utf8');
      expect(envValue(env, 'NODE_EXTRA_CA_CERTS')).toBe('/etc/ssl/central-ca.pem');
      expect(env).not.toContain('TRUSTED_CA_FILE');
      expect(env).not.toContain('OPENLDR_TRUST_GID');
      expect(readdirSync(join(dir, 'config', 'trust'))).toEqual([]);
    } finally {
      chmodSync(join(dir, 'config', 'trust'), 0o755);
    }
  }, 60_000);

  it('moves the path in an .env with Windows line ends, and keeps them', () => {
    const dir = oldInstall(OLD_DEFAULT, '');
    const crlf = readFileSync(join(dir, '.env'), 'utf8').replace(/\n/g, '\r\n');
    writeFileSync(join(dir, '.env'), crlf);
    expect(installSh(['--no-start'], undefined, {}, dir).code).toBe(0);
    const env = readFileSync(join(dir, '.env'), 'utf8');
    expect(env).toContain('NODE_EXTRA_CA_CERTS=/etc/openldr/trust/ca.pem\r\n');
    expect(env).toContain('TRUSTED_CA_FILE=/etc/openldr/trust/ca.pem\r\n');
    expect(env).toMatch(/OPENLDR_TRUST_GID=\d+\r\n/);
    expect(env).not.toContain('central-ca.pem');
    // Every line that was there keeps its line end.
    for (const line of ENV_BEFORE_LOCAL_SIGN_IN.split('\n').filter(Boolean)) expect(env).toContain(`${line}\r\n`);
  }, 60_000);

  it('writes the moved .env in one step, with every new key, and leaves no temporary file', () => {
    const dir = oldInstall(OLD_DEFAULT, '');
    expect(installSh(['--no-start'], undefined, {}, dir).code).toBe(0);
    expect(readdirSync(dir).filter((f) => f.startsWith('.env'))).toEqual(['.env']);
    // One replacement of the file: the script builds the whole new text, then renames once.
    const script = readFileSync(join(REPO, 'install/install.sh'), 'utf8');
    const block = script.slice(script.indexOf('# An install made before the trust folder'), script.indexOf('if [ ! -f "$DIR/config/nginx/certs/fullchain.pem" ]'));
    expect(block.match(/mv "\$DIR\/\.env\.tmp" "\$DIR\/\.env"/g)).toHaveLength(1);
    expect(block).not.toMatch(/>> "\$DIR\/\.env"/);
  }, 60_000);

  it.skipIf(process.platform === 'win32')('makes a copied certificate readable by the api user, whatever the old file allowed', () => {
    const dir = oldInstall(OLD_DEFAULT, 'OLD CENTRAL CERTIFICATE\n');
    chmodSync(central(dir), 0o600);
    expect(installSh(['--no-start'], undefined, { }, dir).code).toBe(0);
    expect(statSync(trust(dir, 'ca.pem')).mode & 0o777).toBe(0o644);
    // And a fresh, empty one.
    const fresh = installSh(['--no-start']);
    expect(statSync(trust(fresh.dir, 'ca.pem')).mode & 0o777).toBe(0o644);
  }, 120_000);

  it('leaves a custom NODE_EXTRA_CA_CERTS in an existing .env alone and adds no TRUSTED_CA_FILE', () => {
    const dir = oldInstall('NODE_EXTRA_CA_CERTS=/etc/ssl/our-own-ca.pem', '');
    expect(installSh(['--no-start'], undefined, {}, dir).code).toBe(0);
    const env = readFileSync(join(dir, '.env'), 'utf8');
    expect(envValue(env, 'NODE_EXTRA_CA_CERTS')).toBe('/etc/ssl/our-own-ca.pem');
    expect(env).not.toContain('TRUSTED_CA_FILE');
    expect(env).not.toContain('OPENLDR_TRUST_GID');
  }, 60_000);

  it.each([
    'NODE_EXTRA_CA_CERTS=/etc/ssl/central-caXpem',
    'NODE_EXTRA_CA_CERTS=/etc/ssl/central-ca.pem.bak',
    'node_extra_ca_certs=/etc/ssl/central-ca.pem',
    'NODE_EXTRA_CA_CERTS=/etc/ssl/Central-CA.pem',
    '#NODE_EXTRA_CA_CERTS=/etc/ssl/central-ca.pem',
  ])('leaves the near match %s alone and adds nothing', (line) => {
    const dir = oldInstall(line, '');
    expect(installSh(['--no-start'], undefined, {}, dir).code).toBe(0);
    const env = readFileSync(join(dir, '.env'), 'utf8');
    expect(env).toContain(`${line}\n`);
    expect(env).not.toContain('TRUSTED_CA_FILE');
    expect(env).not.toContain('OPENLDR_TRUST_GID');
  }, 60_000);

  it('leaves an .env with no NODE_EXTRA_CA_CERTS line alone', () => {
    const r = installSh(['--no-start'], ENV_BEFORE_LOCAL_SIGN_IN);
    const env = readFileSync(join(r.dir, '.env'), 'utf8');
    expect(env).not.toContain('TRUSTED_CA_FILE');
    expect(env).not.toContain('NODE_EXTRA_CA_CERTS');
  }, 60_000);

  describe('the compose file', () => {
    const compose = readFileSync(join(REPO, 'deploy/install/docker-compose.yml'), 'utf8');
    const service = (name: string): string => new RegExp(`^  ${name}:\\n((?:    .*\\n|\\n)+)`, 'm').exec(compose)?.[1] ?? '';

    it('mounts the trust folder in the api, read and write, and keeps the old file mount', () => {
      const api = service('api');
      expect(api).toMatch(/^      - \.\/config\/trust:\/etc\/openldr\/trust$/m);
      expect(api).toContain('./config/nginx/certs/central/fullchain.pem:/etc/ssl/central-ca.pem:ro');
    });

    it('lets the api reach this computer as host.docker.internal, the name on a central certificate', () => {
      // Docker Engine on Linux does not define the name; without it a site on the same computer as
      // its central fails sync with ENOTFOUND (checklist R2, 2026-12-04).
      expect(service('api')).toMatch(/^    extra_hosts:\n      - "host\.docker\.internal:host-gateway"$/m);
    });

    it('gives the folder to the api user before the api starts', () => {
      const init = service('trust-init');
      expect(init).toContain('./config/trust:/trust');
      expect(init).toMatch(/user: "0:0"/);
      expect(init).toContain('chown 10001:${OPENLDR_TRUST_GID:-10001} /trust /trust/ca.pem');
      expect(init).toContain('chmod 2775 /trust');
      expect(init).toContain('chmod 0664 /trust/ca.pem');
      expect(init).toMatch(/restart: "no"/);
      expect(init).toMatch(/network_mode: none/);
      expect(service('api')).toMatch(/trust-init: \{ condition: service_completed_successfully \}/);
    });

    /** Runs the service's own command on a temp folder, with a chown that only records what it was asked. */
    function runInit(prepare: (folder: string) => void): { code: number; out: string; folder: string; chowned: string } {
      const m = /^      - "(.*)"$/m.exec(service('trust-init'));
      if (!m) throw new Error('no command line in trust-init');
      const folder = tempDir('openldr-trust-init-');
      const bin = tempDir('openldr-fakebin-');
      const log = join(bin, 'chown.log');
      writeFileSync(join(bin, 'chown'), `#!/bin/sh\necho "$@" >> '${toPosix(log)}'\n`);
      chmodSync(join(bin, 'chown'), 0o755);
      writeFileSync(join(bin, 'chgrp'), `#!/bin/sh\necho "chgrp $@" >> '${toPosix(log)}'\n`);
      chmodSync(join(bin, 'chgrp'), 0o755);
      prepare(folder);
      const command = m[1]!.replace(/\\"/g, '"').replace(/\$\{OPENLDR_TRUST_GID:-10001\}/g, '4321').replaceAll('/install.env', `${toPosix(folder)}/install.env`).replaceAll('/trust', toPosix(folder));
      const r = spawnSync('/bin/sh', ['-c', command], { encoding: 'utf8', env: { ...process.env, PATH: `${toPosix(bin)}:${process.env.PATH ?? ''}` }, stdio: ['ignore', 'pipe', 'pipe'] });
      return { code: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}`, folder, chowned: existsSync(log) ? readFileSync(log, 'utf8') : '' };
    }

    it('mounts the install .env in trust-init, so it can open it to the api for backups', () => {
      expect(service('trust-init')).toMatch(/^      - \.\/\.env:\/install\.env$/m);
    });

    it.skipIf(process.platform === 'win32')('the init command gives .env to the api group at 0640, keeping its owner and its text', () => {
      const r = runInit((folder) => { writeFileSync(join(folder, 'install.env'), 'A=1\n'); chmodSync(join(folder, 'install.env'), 0o600); });
      expect(r.code, r.out).toBe(0);
      expect(r.chowned).toContain(`chgrp 10001 ${toPosix(r.folder)}/install.env`);
      expect(r.chowned).not.toMatch(/^10001:\S* .*install\.env/m);
      expect(statSync(join(r.folder, 'install.env')).mode & 0o777).toBe(0o640);
      expect(readFileSync(join(r.folder, 'install.env'), 'utf8')).toBe('A=1\n');
    });

    it.skipIf(process.platform === 'win32')('the init command leaves a linked .env alone, warns, and still lets the api start', () => {
      const r = runInit((folder) => { writeFileSync(join(folder, 'real.env'), 'A=1\n'); chmodSync(join(folder, 'real.env'), 0o600); symlinkSync(join(folder, 'real.env'), join(folder, 'install.env')); });
      expect(r.code, r.out).toBe(0);
      expect(r.out).toContain('backups cannot read it');
      expect(r.chowned).not.toContain('chgrp');
      expect(statSync(join(r.folder, 'real.env')).mode & 0o777).toBe(0o600);
    });

    it.skipIf(process.platform === 'win32')('the init command makes the file, and gives the folder and the file to both users', () => {
      const r = runInit((folder) => writeFileSync(join(folder, 'install.env'), ''));
      expect(r.code).toBe(0);
      expect(readFileSync(join(r.folder, 'ca.pem'), 'utf8')).toBe('');
      expect(r.chowned.split('\n')[0]).toBe(`10001:4321 ${toPosix(r.folder)} ${toPosix(r.folder)}/ca.pem`);
      expect(statSync(join(r.folder, 'ca.pem')).mode & 0o777).toBe(0o664);
      expect(statSync(r.folder).mode & 0o7777).toBe(0o2775);
    });

    it.skipIf(process.platform === 'win32')('the init command opens up a certificate file that only its owner could read, and keeps its text', () => {
      const r = runInit((folder) => {
        writeFileSync(join(folder, 'ca.pem'), 'KEPT\n');
        chmodSync(join(folder, 'ca.pem'), 0o600);
      });
      expect(r.code).toBe(0);
      expect(readFileSync(join(r.folder, 'ca.pem'), 'utf8')).toBe('KEPT\n');
      expect(statSync(join(r.folder, 'ca.pem')).mode & 0o777).toBe(0o664);
    });

    it.skipIf(process.platform === 'win32')('the init command fails, and changes no owner, when ca.pem is a folder or a link', () => {
      const asFolder = runInit((folder) => mkdirSync(join(folder, 'ca.pem')));
      expect(asFolder.code).not.toBe(0);
      expect(asFolder.out).toContain('is not a plain file');
      expect(asFolder.chowned).toBe('');
      const asLink = runInit((folder) => {
        writeFileSync(join(folder, 'elsewhere'), 'x');
        symlinkSync(join(folder, 'elsewhere'), join(folder, 'ca.pem'));
      });
      expect(asLink.code).not.toBe(0);
      expect(asLink.chowned).toBe('');
    });

    it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('the init command fails when the file cannot be made', () => {
      const r = runInit((folder) => chmodSync(folder, 0o555));
      chmodSync(r.folder, 0o755);
      expect(r.code).not.toBe(0);
      expect(r.chowned).toBe('');
    });

    it('names uid 10001, the user the api image runs as, with group 10001, the group trust-init gives .env to', () => {
      // useradd --system alone made a system group with the next free number (999 in the 0.1.25 build),
      // so a .env given to group 10001 stayed unreadable to the api on native Linux Docker.
      const df = readFileSync(join(REPO, 'apps/server/Dockerfile'), 'utf8');
      expect(df).toMatch(/groupadd --system --gid 10001 openldr/);
      expect(df).toMatch(/useradd --system --uid 10001 --gid 10001 openldr/);
    });
  });

  it('the PowerShell installer holds the same paths, marker and migration', () => {
    // A static check. Nothing here runs PowerShell.
    const ps1 = readFileSync(join(REPO, 'install/install.ps1'), 'utf8');
    expect(ps1).toContain('TRUSTED_CA_FILE=/etc/openldr/trust/ca.pem');
    expect(ps1).toContain('NODE_EXTRA_CA_CERTS=/etc/openldr/trust/ca.pem');
    expect(ps1).toContain('config/trust/ca.pem');
    expect(ps1).toContain('config/trust/.migrated');
    expect(ps1).toContain('config/nginx/certs/central/fullchain.pem');
    // The old default, as the pattern that finds it in an existing .env. No other value is moved.
    expect(ps1).toContain("'(?m)^NODE_EXTRA_CA_CERTS=/etc/ssl/central-ca\\.pem\\r?$'");
    expect(ps1).toContain("-cnotmatch '(?m)^TRUSTED_CA_FILE='");
    // Only when the marker is missing, through a temporary name, and the marker is written after the copy.
    const guard = ps1.indexOf('if (-not (Test-Path $trustMarker)) {');
    const copy = ps1.indexOf('Copy-Item -Path $centralCa -Destination "$trustCa.tmp" -Force');
    const move = ps1.indexOf('Move-Item -Path "$trustCa.tmp" -Destination $trustCa -Force');
    const marker = ps1.indexOf('New-Item -ItemType File -Path $trustMarker');
    expect(guard).toBeGreaterThan(-1);
    expect(copy).toBeGreaterThan(guard);
    expect(move).toBeGreaterThan(copy);
    expect(marker).toBeGreaterThan(move);
    // An empty old file is not copied.
    expect(ps1).toContain('(Get-Item $centralCa).Length -gt 0');
    // The path in .env moves only once the folder is ready, in one write, as UTF-8 without a
    // byte order mark, so a value with letters outside ASCII is not damaged.
    const block = ps1.slice(ps1.indexOf('# An install made before the trust folder'), ps1.indexOf('$certDir = "$Dir/config/nginx/certs"'));
    expect(block).toContain('if ($trustReady -and (');
    expect(block).toContain('[System.IO.File]::ReadAllText($envPath)');
    // Through a temporary file beside it that gets the same access rules, then one replace, so a
    // run that stops half way leaves a whole old file or a whole new one.
    const acl = block.indexOf('Set-Acl -Path $envTmp -AclObject (Get-Acl -Path $envPath)');
    const write = block.indexOf('[System.IO.File]::WriteAllText($envTmp, $envText, (New-Object System.Text.UTF8Encoding($false)))');
    const swap = block.indexOf('[System.IO.File]::Replace($envTmp, $envPath, [NullString]::Value)');
    expect(acl).toBeGreaterThan(-1);
    expect(write).toBeGreaterThan(acl);
    expect(swap).toBeGreaterThan(write);
    expect(block).not.toContain('WriteAllText($envPath');
    // The old default is matched and replaced with case kept: PowerShell's plain -match ignores case.
    expect(block).toContain("$envText -cmatch '(?m)^NODE_EXTRA_CA_CERTS=/etc/ssl/central-ca\\.pem\\r?$'");
    expect(block).toContain("$envText -creplace '(?m)^NODE_EXTRA_CA_CERTS=/etc/ssl/central-ca\\.pem(\\r?)$'");
    expect(block).not.toMatch(/ -(match|replace|notmatch) /);
    expect(block).not.toContain('-Encoding ascii');
    expect(block).not.toContain('Add-Content');
    expect(ps1).toContain('$trustReady = (Test-Path $trustCa -PathType Leaf) -and (Test-Path $trustMarker)');
  });
});

describe('the openldr wrapper and openldr trust add', () => {
  // The wrapper runs the CLI with `docker compose exec -T`: no terminal. So `openldr trust add
  // <file>` cannot ask "Trust this certificate?". It prints the fingerprint and says to give
  // --fingerprint (packages/cli/src/network.test.ts, 'refuses to add without a prompt when it
  // cannot ask'). The guides give that as the way on the server edition. If the wrapper ever gets
  // a terminal, this test fails and the guides must change with it.
  it('runs the CLI without a terminal, in both wrappers', () => {
    const sh = readFileSync(join(REPO, 'install/install.sh'), 'utf8');
    const execs = sh.split('\n').filter((l) => /docker compose exec .* api node \/app\/cli\/dist\/index\.js/.test(l));
    expect(execs.length).toBeGreaterThanOrEqual(3);
    for (const line of execs) expect(line).toMatch(/docker compose exec -T /);
  });
});

describe('install.sh storage keys', () => {
  it('writes Garage-format storage keys and points S3 at the storage service', () => {
    const r = installSh(['--no-start']);
    expect(r.code).toBe(0);
    const env = readFileSync(join(r.dir, '.env'), 'utf8');
    expect(env).toMatch(/^S3_ENDPOINT=http:\/\/storage:3900$/m);
    expect(env).toMatch(/^S3_ACCESS_KEY_ID=GK[0-9a-f]{24}$/m);
    expect(env).toMatch(/^S3_SECRET_ACCESS_KEY=[0-9a-f]{64}$/m);
    expect(env).toMatch(/^GARAGE_RPC_SECRET=[0-9a-f]{64}$/m);
    expect(env).toMatch(/^GARAGE_ADMIN_TOKEN=[0-9a-f]{64}$/m);
  }, 60_000);
});

/** Keys of an .env, in file order. */
function envKeys(text: string): string[] {
  return text.split(/\r?\n/).map((l) => /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(l)?.[1]).filter((k): k is string => !!k);
}

function envValue(text: string, key: string): string | undefined {
  return new RegExp(`^${key}=(.*)$`, 'm').exec(text)?.[1];
}

// Every key install.sh wrote for a Postgres-target install before local sign-in existed.
const KEYS_BEFORE_LOCAL_SIGN_IN = [
  'OPENLDR_VERSION', 'SERVER_NAME', 'PUBLIC_ORIGIN', 'GATEWAY_HTTP_PORT', 'GATEWAY_HTTPS_PORT',
  'COMPOSE_PROJECT_NAME', 'TLS_MODE', 'PORT', 'NODE_ENV', 'TRUST_PROXY', 'INTERNAL_DATABASE_URL',
  'TARGET_STORE_ADAPTER', 'TARGET_DATABASE_URL', 'POSTGRES_PASSWORD', 'S3_ENDPOINT', 'S3_REGION',
  'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'S3_BUCKET', 'S3_FORCE_PATH_STYLE', 'GARAGE_RPC_SECRET',
  'GARAGE_ADMIN_TOKEN', 'OIDC_ISSUER_URL', 'OIDC_INTERNAL_JWKS_URL', 'OIDC_INTERNAL_ISSUER_URL',
  'OIDC_WEB_CLIENT_ID', 'KC_HOSTNAME', 'KEYCLOAK_ADMIN', 'KEYCLOAK_ADMIN_PASSWORD',
  'KEYCLOAK_ADMIN_CLIENT_ID', 'KEYCLOAK_ADMIN_CLIENT_SECRET', 'INITIAL_LAB_ADMIN_PASSWORD',
  'TLS_CERT_PATH', 'NODE_EXTRA_CA_CERTS', 'SECRETS_ENCRYPTION_KEY', 'MIGRATE_ON_START',
  'SEED_ON_START', 'LETSENCRYPT_EMAIL', 'MARKETPLACE_REGISTRY_URL',
];
const KEYCLOAK_ONLY_KEY = /^(OIDC_|KC_|KEYCLOAK_|INITIAL_LAB_ADMIN_PASSWORD$)/;
// Added with the managed trust folder: the file Settings > Network changes, and the group that may write it.
const TRUST_KEYS = ['TRUSTED_CA_FILE', 'OPENLDR_TRUST_GID'];

// The shape of an .env written by an installer from before this change: no AUTH_ADAPTER line
// (so the server defaults to Keycloak) and no COMPOSE_PROFILES line.
const ENV_BEFORE_LOCAL_SIGN_IN = [
  'SERVER_NAME=localhost',
  'PUBLIC_ORIGIN=https://localhost:18443',
  'GATEWAY_HTTP_PORT=18080',
  'GATEWAY_HTTPS_PORT=18443',
  'OIDC_ISSUER_URL=https://localhost:18443/auth/realms/openldr',
  'KC_HOSTNAME=https://localhost:18443/auth',
  'KEYCLOAK_ADMIN_PASSWORD=kept-admin-password',
  'KEYCLOAK_ADMIN_CLIENT_SECRET=kept-client-secret',
  'INITIAL_LAB_ADMIN_PASSWORD=kept-lab-password',
  'SECRETS_ENCRYPTION_KEY=a2VwdC1rZXkta2VwdC1rZXkta2VwdC1rZXkta2VwdC0=',
  '',
].join('\n');

describe('install.sh sign-in mode', () => {
  it('defaults to local sign-in and writes no Keycloak settings', () => {
    const r = installSh(['--no-start']);
    expect(r.code).toBe(0);
    const env = readFileSync(join(r.dir, '.env'), 'utf8');
    const expected = [...KEYS_BEFORE_LOCAL_SIGN_IN.filter((k) => !KEYCLOAK_ONLY_KEY.test(k)), 'AUTH_ADAPTER', ...TRUST_KEYS];
    expect(envKeys(env).sort()).toEqual(expected.sort());
    expect(envValue(env, 'AUTH_ADAPTER')).toBe('local');
    expect(envValue(env, 'SECRETS_ENCRYPTION_KEY')).toMatch(/^.{40,}$/);
  }, 60_000);

  it('with --auth keycloak writes the same keys as before, plus the mode and the keycloak profile', () => {
    const r = installSh(['--no-start', '--auth', 'keycloak']);
    expect(r.code).toBe(0);
    const env = readFileSync(join(r.dir, '.env'), 'utf8');
    expect(envKeys(env).sort()).toEqual([...KEYS_BEFORE_LOCAL_SIGN_IN, 'AUTH_ADAPTER', 'COMPOSE_PROFILES', ...TRUST_KEYS].sort());
    expect(envValue(env, 'AUTH_ADAPTER')).toBe('keycloak');
    expect(envValue(env, 'COMPOSE_PROFILES')).toBe('keycloak');
    expect(envValue(env, 'OIDC_ISSUER_URL')).toBe('https://localhost:18443/auth/realms/openldr');
    expect(envValue(env, 'OIDC_INTERNAL_JWKS_URL')).toBe('http://keycloak:8080/auth/realms/openldr/protocol/openid-connect/certs');
    expect(envValue(env, 'OIDC_INTERNAL_ISSUER_URL')).toBe('http://keycloak:8080/auth/realms/openldr');
    expect(envValue(env, 'OIDC_WEB_CLIENT_ID')).toBe('openldr-web');
    expect(envValue(env, 'KC_HOSTNAME')).toBe('https://localhost:18443/auth');
    expect(envValue(env, 'KEYCLOAK_ADMIN')).toBe('admin');
    expect(envValue(env, 'KEYCLOAK_ADMIN_CLIENT_ID')).toBe('openldr-admin');
    for (const k of ['KEYCLOAK_ADMIN_PASSWORD', 'KEYCLOAK_ADMIN_CLIENT_SECRET', 'INITIAL_LAB_ADMIN_PASSWORD']) {
      expect(envValue(env, k)).toMatch(/^[A-Za-z0-9]{24}$/);
    }
  }, 60_000);

  it('local: starts without Keycloak, does not wait for it, and prints a setup code', () => {
    const r = installSh(['--ready-timeout', '1']);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/FAKE-DOCKER: compose -f docker-compose\.yml up -d/);
    expect(r.out).not.toMatch(/--profile keycloak/);
    expect(r.out).not.toMatch(/keycloak realm/);
    // Only the fake docker answers `auth setup-code --json` with this code, so seeing it proves
    // the installer asked the api container through the ./openldr wrapper.
    expect(r.out).toMatch(/Setup code: TEST-CODE-0001/);
    expect(r.out).toMatch(/valid for 30 minutes/);
    expect(r.out).not.toMatch(/Keycloak admin password/);
    expect(r.out).not.toMatch(/labadmin/);
    // Success prints no reason line.
    expect(r.out).not.toMatch(/Reason:/);
  }, 60_000);

  it('local: when no setup code comes back, prints the last line of the reason and no more', () => {
    const r = installSh(['--ready-timeout', '1'], undefined, {
      FAKE_SETUP_CODE_ERROR: 'auth setup-code failed: database is not migrated',
    });
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Could not get a setup code yet/);
    expect(r.out).toMatch(/^ {2}Reason: auth setup-code failed: database is not migrated$/m);
    expect(r.out).not.toMatch(/an earlier log line/);
    expect(r.out).not.toMatch(/Setup code:/);
  }, 60_000);

  it('keycloak: starts with the keycloak profile and still waits for the realm', () => {
    const r = installSh(['--auth', 'keycloak', '--ready-timeout', '1']);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/FAKE-DOCKER: compose -f docker-compose\.yml --profile keycloak up -d/);
    expect(r.out).toMatch(/keycloak realm still starting/);
    expect(r.out).toMatch(/Keycloak admin password/);
    expect(r.out).not.toMatch(/setup-code/);
  }, 60_000);

  // An install made before this change has no AUTH_ADAPTER line, so it runs Keycloak. The new
  // compose file starts Keycloak only under its profile, so a re-run must turn the profile on and
  // touch nothing else.
  it('a re-run on an install from before this change keeps Keycloak running', () => {
    const r = installSh(['--no-start'], ENV_BEFORE_LOCAL_SIGN_IN);
    expect(r.code).toBe(0);
    const env = readFileSync(join(r.dir, '.env'), 'utf8');
    expect(env).toBe(`${ENV_BEFORE_LOCAL_SIGN_IN}COMPOSE_PROFILES=keycloak\n`);
  }, 60_000);

  it('refuses to move an existing install to another sign-in mode', () => {
    const toKeycloak = installSh(['--no-start', '--auth', 'keycloak'], 'AUTH_ADAPTER=local\n');
    expect(toKeycloak.code).toBe(2);
    expect(toKeycloak.out).toMatch(/not supported/);
    const toLocal = installSh(['--no-start', '--auth', 'local'], ENV_BEFORE_LOCAL_SIGN_IN);
    expect(toLocal.code).toBe(2);
    expect(toLocal.out).toMatch(/not supported/);
  }, 60_000);

  it('rejects a sign-in mode it does not install', () => {
    const r = installSh(['--no-start', '--auth', 'oidc']);
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/--auth must be 'local' or 'keycloak'/);
  }, 60_000);
});

// ---------------------------------------------------------------------------------------------
// The ./openldr wrapper install.sh writes, run for real with `sh` against a fake `docker`.
//
// The wrapper text is taken out of install.sh, so these tests run what an install gets. The fake
// `docker` records each call in its own folder: the arguments one per line, the OPENLDR_* settings
// it was given, and what came in on standard input. Nothing here starts a container: the fake is
// first on PATH, and DOCKER_HOST points nowhere in case it ever is not.
//
// Skipped on Windows: the wrapper's file modes and `id` call are Linux and macOS behaviour, and
// Git Bash cannot show a 0600 file (unproven on Windows and macOS).
// ---------------------------------------------------------------------------------------------

const INSTALL_SH = readFileSync(join(REPO, 'install/install.sh'), 'utf8');

/** The text between `<<'TAG'` and the closing TAG line in install.sh. */
function heredoc(tag: string): string {
  const m = new RegExp(`<<'${tag}'\\n([\\s\\S]*?)\\n${tag}\\n`).exec(INSTALL_SH);
  if (!m) throw new Error(`no <<'${tag}' heredoc in install/install.sh`);
  return `${m[1]}\n`;
}

// Made-up values.
const W_KEY = 'oldr_TESTKEYwrapperTESTKEYwrapperTESTKEYwrapp';
const W_PASSWORD = ' pw-Wrapper 1 ';
const W_SESSION = '{"version":1,"sessions":{"http://127.0.0.1:3000":{"cookie":{"name":"openldr_session","value":"sidW.cookieSecretWRAPPER1"},"username":"alice","savedAt":"2026-11-13T00:00:00.000Z"}}}';
const W_COOKIE = 'sidW.cookieSecretWRAPPER1';
const SETTINGS = ['OPENLDR_KEY', 'OPENLDR_KEY_FILE', 'OPENLDR_SESSION', 'OPENLDR_URL', 'OPENLDR_ALLOW_PLAIN_HTTP', 'MSYS_NO_PATHCONV'];

/** What the fake docker saw on one call. */
interface DockerCall { args: string[]; env: Record<string, string>; stdin: string; cwd: string }

interface RunOpts {
  env?: Record<string, string>; input?: string; stdout?: string; exit?: number;
  /** Options for `sh` itself, such as -x. */
  shArgs?: string[];
  /** The folder the wrapper is run from; the temporary work folder by default. */
  cwd?: string;
  /** Run this instead of `sh <wrapper>`, for example ['./openldr'] or ['sh', 'openldr']. */
  command?: string[];
  /** A folder put first on PATH, before the fake docker's. */
  pathFirst?: string;
  /** Another install folder's wrapper, from install(); the first one by default. */
  wrapper?: string;
}
interface RunResult { code: number; stdout: string; stderr: string; calls: DockerCall[] }

interface WrapperHost {
  root: string; home: string; work: string; tmp: string;
  /** The first install's wrapper and the session file it keeps. */
  wrapper: string;
  sessionFile: string;
  /** The session folder every install shares: ~/.config/openldr/docker. */
  sessionDir: string;
  /** Another install folder under the same home. */
  install(name: string): { wrapper: string; sessionFile: string };
  run(args: string[], opts?: RunOpts): RunResult;
  /** The wrapper's environment for one run, for a test that starts it itself. */
  envFor(opts?: RunOpts): Record<string, string>;
  calls(): DockerCall[];
  resetCalls(): void;
}

/** The session file a wrapper in `folder` keeps: a cksum of the folder's real path, as the wrapper
 *  works it out, so this checks the wrapper's naming rather than copying it. */
function sessionFileOf(home: string, folder: string): string {
  const sum = spawnSync('cksum', [], { input: realpathSync(folder), encoding: 'utf8' }).stdout.trim().split(/\s+/);
  return join(home, '.config', 'openldr', 'docker', `${sum[0]}-${sum[1]}.json`);
}

function wrapperHost(): WrapperHost {
  const root = tempDir('openldr-wrapper-');
  const dirs = { bin: join(root, 'bin'), rec: join(root, 'rec'), home: join(root, 'home'), work: join(root, 'work'), tmp: join(root, 'tmp') };
  for (const d of Object.values(dirs)) mkdirSync(d);
  const install = (name: string) => {
    const folder = join(root, name);
    mkdirSync(folder);
    const wrapper = join(folder, 'openldr');
    writeFileSync(wrapper, heredoc('WRAPPER'));
    chmodSync(wrapper, 0o755);
    // What makes a folder an install, to the wrapper, as to --wrapper-only.
    writeFileSync(join(folder, 'docker-compose.yml'), 'services: {}\n');
    writeFileSync(join(folder, '.env'), 'OPENLDR_VERSION=0.1.8\n');
    return { wrapper, sessionFile: sessionFileOf(dirs.home, folder) };
  };
  const first = install('w');
  // One file per argument, so an argument that holds a newline is recorded whole.
  writeFileSync(
    join(dirs.bin, 'docker'),
    [
      '#!/bin/sh',
      'n=$(ls "$FAKE_REC" | wc -l | tr -d " ")',
      'd="$FAKE_REC/call$n"',
      'mkdir "$d"',
      'pwd -P > "$d/cwd"',
      'i=0',
      'for a in "$@"; do printf %s "$a" > "$d/arg.$i"; i=$((i + 1)); done',
      `for v in ${SETTINGS.join(' ')}; do`,
      '  eval "if [ -n \\"\\${$v+x}\\" ]; then printf %s \\"\\$$v\\" > \\"\\$d/env.$v\\"; fi"',
      'done',
      'cat > "$d/stdin"',
      'if [ -n "${FAKE_STDOUT:-}" ]; then printf "%s\\n" "$FAKE_STDOUT"; fi',
      'exit "${FAKE_EXIT:-0}"',
      '',
    ].join('\n'),
  );
  chmodSync(join(dirs.bin, 'docker'), 0o755);
  const calls = (): DockerCall[] =>
    readdirSync(dirs.rec).sort((a, b) => Number(a.slice(4)) - Number(b.slice(4))).map((c) => {
      const d = join(dirs.rec, c);
      const env: Record<string, string> = {};
      const args: string[] = [];
      for (const f of readdirSync(d)) {
        if (f.startsWith('env.')) env[f.slice(4)] = readFileSync(join(d, f), 'utf8');
        if (f.startsWith('arg.')) args[Number(f.slice(4))] = readFileSync(join(d, f), 'utf8');
      }
      return { args, env, stdin: readFileSync(join(d, 'stdin'), 'utf8'), cwd: readFileSync(join(d, 'cwd'), 'utf8').trim() };
    });
  const resetCalls = () => {
    rmSync(dirs.rec, { recursive: true, force: true });
    mkdirSync(dirs.rec);
  };
  // A clean environment: no real OPENLDR_* or XDG_CONFIG_HOME from the machine running the tests.
  const envFor = (opts: RunOpts = {}): Record<string, string> => ({
    PATH: `${opts.pathFirst ? `${opts.pathFirst}:` : ''}${dirs.bin}:${process.env.PATH ?? ''}`,
    HOME: dirs.home,
    TMPDIR: dirs.tmp,
    DOCKER_HOST: 'tcp://127.0.0.1:1',
    FAKE_REC: dirs.rec,
    ...(opts.stdout !== undefined ? { FAKE_STDOUT: opts.stdout } : {}),
    ...(opts.exit !== undefined ? { FAKE_EXIT: String(opts.exit) } : {}),
    ...opts.env,
  });
  return {
    root, home: dirs.home, work: dirs.work, tmp: dirs.tmp,
    wrapper: first.wrapper,
    sessionFile: first.sessionFile,
    sessionDir: join(dirs.home, '.config', 'openldr', 'docker'),
    install,
    envFor,
    calls,
    resetCalls,
    run(args, opts = {}) {
      resetCalls();
      const argv = opts.command ?? ['sh', ...(opts.shArgs ?? []), opts.wrapper ?? first.wrapper];
      const r = spawnSync(argv[0]!, [...argv.slice(1), ...args], {
        cwd: opts.cwd ?? dirs.work, encoding: 'utf8', input: opts.input ?? '', env: envFor(opts), timeout: 20_000,
      });
      return { code: r.status ?? 1, stdout: r.stdout, stderr: r.stderr, calls: calls() };
    },
  };
}

/** Writes a stored session for this host's first install, as login would. */
function storeSession(h: WrapperHost, text = `${W_SESSION}\n`): void {
  mkdirSync(h.sessionDir, { recursive: true, mode: 0o700 });
  chmodSync(join(h.home, '.config', 'openldr'), 0o700);
  chmodSync(h.sessionDir, 0o700);
  writeFileSync(h.sessionFile, text, { mode: 0o600 });
}

const UID_GID = platform() === 'win32' ? '' : `${process.getuid?.()}:${process.getgid?.()}`;
/** Everything the wrapper puts before the CLI's own arguments, with these `-e` names. */
const prefix = (...names: string[]) => [
  'compose', 'exec', '-T', ...names.flatMap((n) => ['-e', n]), '-u', UID_GID, '-w', '/', 'api', 'node', '/app/cli/dist/index.js',
];

/** The wrapper's refusal when its folder is not an install. */
const notInstall = (folder: string) =>
  `This script must stay in its install folder, or be a link to it. ${realpathSync(folder)} has no .env or no docker-compose.yml.\n`;

const onPath = (cmd: string) => spawnSync('sh', ['-c', `command -v ${cmd}`], { encoding: 'utf8' });
/** sh's own path, for a run whose PATH does not hold it. */
const SH_PATH = platform() === 'win32' ? '' : onPath('sh').stdout.trim();
/** The shells a test runs the wrapper under: sh (dash on Debian and Ubuntu), bash, and busybox sh
 *  where it is installed. */
const SHELLS: [string, string[]][] = [
  ['sh', ['sh']],
  ['bash', [BASH]],
  ...(platform() !== 'win32' && onPath('busybox').status === 0 ? [['busybox sh', ['busybox', 'sh']] as [string, string[]]] : []),
];

/** Every file under `dir`, as paths relative to it. */
function filesUnder(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string, rel: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { out.push(`${r}/`); walk(join(d, e.name), r); } else out.push(r);
    }
  };
  walk(dir, '');
  return out.sort();
}

describe.skipIf(platform() === 'win32')('the ./openldr wrapper', () => {
  it('passes every other command through unchanged, spaces and all, with its exit code and input', () => {
    const h = wrapperHost();
    const args = ['ingest', 'data/my file.json', '--note', 'a "quoted" $HOME * word', ''];
    const r = h.run(args, { input: 'piped input\n', exit: 3 });
    expect(r.code).toBe(3);
    expect(r.calls).toHaveLength(1);
    // Nothing set: exactly the call the wrapper made before sign-in existed.
    expect(r.calls[0]!.args).toEqual([...prefix(), ...args]);
    expect(r.calls[0]!.stdin).toBe('piped input\n');
    expect(r.calls[0]!.env.MSYS_NO_PATHCONV).toBe('1');
  });

  it('hands OPENLDR_KEY in by name, never as an argument', () => {
    const h = wrapperHost();
    const r = h.run(['report', 'list', '--json'], { env: { OPENLDR_KEY: W_KEY } });
    expect(r.code).toBe(0);
    expect(r.calls[0]!.args).toEqual([...prefix('OPENLDR_KEY'), 'report', 'list', '--json']);
    expect(r.calls[0]!.env.OPENLDR_KEY).toBe(W_KEY);
    expect(r.calls[0]!.args.join(' ')).not.toContain(W_KEY);
    expect(r.stdout + r.stderr).not.toContain(W_KEY);
  });

  it('hands OPENLDR_URL and OPENLDR_ALLOW_PLAIN_HTTP in by name when they are set', () => {
    const h = wrapperHost();
    const r = h.run(['health'], { env: { OPENLDR_URL: 'http://lab.example:3000', OPENLDR_ALLOW_PLAIN_HTTP: 'true' } });
    expect(r.calls[0]!.args).toEqual([...prefix('OPENLDR_URL', 'OPENLDR_ALLOW_PLAIN_HTTP'), 'health']);
    expect(r.calls[0]!.env.OPENLDR_URL).toBe('http://lab.example:3000');
  });

  it('reads OPENLDR_KEY_FILE on the host and hands the key in as OPENLDR_KEY', () => {
    const h = wrapperHost();
    const keyFile = join(h.root, 'key.txt');
    writeFileSync(keyFile, `${W_KEY}\n`);
    const r = h.run(['report', 'list'], { env: { OPENLDR_KEY_FILE: keyFile } });
    expect(r.code).toBe(0);
    expect(r.calls[0]!.args).toEqual([...prefix('OPENLDR_KEY'), 'report', 'list']);
    expect(r.calls[0]!.env.OPENLDR_KEY).toBe(W_KEY);
    expect(r.calls[0]!.args.join(' ')).not.toContain(W_KEY);
    expect(r.stdout + r.stderr).not.toContain(W_KEY);
  });

  it('stops on a key file that is missing, empty or not named, and never falls through to a session', () => {
    const h = wrapperHost();
    storeSession(h);
    const missing = join(h.root, 'no-such-key');
    const r = h.run(['report', 'list'], { env: { OPENLDR_KEY_FILE: missing } });
    expect(r.code).toBe(1);
    expect(r.stderr).toBe(`The key file named by OPENLDR_KEY_FILE cannot be read: ${missing}\n`);
    expect(r.calls).toEqual([]);

    const empty = join(h.root, 'empty-key');
    writeFileSync(empty, ' \n');
    const e = h.run(['report', 'list'], { env: { OPENLDR_KEY_FILE: empty } });
    expect(e.code).toBe(1);
    expect(e.stderr).toBe(`The key file named by OPENLDR_KEY_FILE is empty: ${empty}\n`);
    expect(e.calls).toEqual([]);

    const unnamed = h.run(['report', 'list'], { env: { OPENLDR_KEY_FILE: '' } });
    expect(unnamed.code).toBe(1);
    expect(unnamed.stderr).toBe('OPENLDR_KEY_FILE is set but empty. Set it, or unset it.\n');
    expect(unnamed.calls).toEqual([]);
  });

  it('login without a terminal pipes the password in and keeps the session line owner-only', () => {
    const h = wrapperHost();
    const r = h.run(['login', '--username', 'alice'], { input: `${W_PASSWORD}\n`, stdout: W_SESSION, env: { OPENLDR_KEY: W_KEY } });
    expect(r.code).toBe(0);
    expect(r.calls).toHaveLength(1);
    // A key is not handed to login, and the client is told to print the session, not keep it.
    expect(r.calls[0]!.args).toEqual([...prefix(), 'login', '--username', 'alice', '--password-stdin', '--session-out']);
    expect(r.calls[0]!.stdin).toBe(`${W_PASSWORD}\n`);
    expect(r.calls[0]!.args.join(' ')).not.toContain(W_PASSWORD.trim());

    expect(readFileSync(h.sessionFile, 'utf8')).toBe(`${W_SESSION}\n`);
    expect(statSync(h.sessionFile).mode & 0o777).toBe(0o600);
    expect(statSync(join(h.home, '.config', 'openldr')).mode & 0o777).toBe(0o700);
    expect(statSync(h.sessionDir).mode & 0o777).toBe(0o700);
    // The session line is kept, not shown.
    expect(r.stdout + r.stderr).not.toContain(W_COOKIE);
    // No temporary file is left beside it, and no session.json is made.
    expect(filesUnder(h.home)).toEqual([
      '.config/', '.config/openldr/', '.config/openldr/docker/', `.config/openldr/docker/${h.sessionFile.split('/').at(-1)}`,
    ]);
  });

  it('login keeps the session under XDG_CONFIG_HOME when it is set', () => {
    const h = wrapperHost();
    const cfg = join(h.home, 'cfg');
    const r = h.run(['login', '--username=alice'], { input: `${W_PASSWORD}\n`, stdout: W_SESSION, env: { XDG_CONFIG_HOME: cfg } });
    expect(r.code).toBe(0);
    expect(r.calls[0]!.args).toEqual([...prefix(), 'login', '--username=alice', '--password-stdin', '--session-out']);
    expect(readFileSync(join(cfg, 'openldr', 'docker', h.sessionFile.split('/').at(-1)!), 'utf8')).toBe(`${W_SESSION}\n`);
  });

  it('login handles --server-url before the command and hands the address on', () => {
    const h = wrapperHost();
    const r = h.run(['--server-url', 'http://127.0.0.1:3999', 'login', '--username', 'alice'], { input: `${W_PASSWORD}\n`, stdout: W_SESSION });
    expect(r.code).toBe(0);
    expect(r.calls[0]!.args).toEqual([
      ...prefix(), '--server-url', 'http://127.0.0.1:3999', 'login', '--username', 'alice', '--password-stdin', '--session-out',
    ]);
    expect(existsSync(h.sessionFile)).toBe(true);
  });

  it('a failed login stores nothing and keeps the session already stored', () => {
    const h = wrapperHost();
    const failed = h.run(['login', '--username', 'alice'], { input: 'wrong\n', stdout: W_SESSION, exit: 1 });
    expect(failed.code).toBe(1);
    expect(existsSync(join(h.home, '.config'))).toBe(false);

    const silent = h.run(['login', '--username', 'alice'], { input: `${W_PASSWORD}\n` });
    expect(silent.code).toBe(1);
    expect(silent.stderr).toContain('nothing was stored');
    expect(existsSync(join(h.home, '.config'))).toBe(false);

    expect(h.run(['login', '--username', 'alice'], { input: `${W_PASSWORD}\n`, stdout: W_SESSION }).code).toBe(0);
    expect(h.run(['login', '--username', 'alice'], { input: 'wrong\n', stdout: 'other', exit: 1 }).code).toBe(1);
    expect(readFileSync(h.sessionFile, 'utf8')).toBe(`${W_SESSION}\n`);
  });

  it('login without a terminal needs --username, and asks the container nothing', () => {
    const h = wrapperHost();
    const r = h.run(['login'], { input: `${W_PASSWORD}\n`, stdout: W_SESSION });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('--username');
    expect(r.calls).toEqual([]);
    expect(existsSync(join(h.home, '.config'))).toBe(false);
  });

  it('login --help is passed through and stores nothing', () => {
    const h = wrapperHost();
    const r = h.run(['login', '--help'], { stdout: 'Usage: openldr login' });
    expect(r.code).toBe(0);
    expect(r.calls[0]!.args).toEqual([...prefix(), 'login', '--help']);
    expect(existsSync(join(h.home, '.config'))).toBe(false);
  });

  it('a later command hands the stored session in by name', () => {
    const h = wrapperHost();
    expect(h.run(['login', '--username', 'alice'], { input: `${W_PASSWORD}\n`, stdout: W_SESSION }).code).toBe(0);
    const r = h.run(['report', 'list']);
    expect(r.calls[0]!.args).toEqual([...prefix('OPENLDR_SESSION'), 'report', 'list']);
    expect(r.calls[0]!.env.OPENLDR_SESSION).toBe(W_SESSION);
    expect(r.calls[0]!.args.join(' ')).not.toContain(W_COOKIE);

    // A key comes first, and then the session is not handed in at all.
    const k = h.run(['report', 'list'], { env: { OPENLDR_KEY: W_KEY } });
    expect(k.calls[0]!.args).toEqual([...prefix('OPENLDR_KEY'), 'report', 'list']);
    expect(k.calls[0]!.env.OPENLDR_SESSION).toBeUndefined();
  });

  it('logout hands the session in and removes the file even when the client fails', () => {
    const h = wrapperHost();
    expect(h.run(['login', '--username', 'alice'], { input: `${W_PASSWORD}\n`, stdout: W_SESSION }).code).toBe(0);
    const r = h.run(['logout'], { exit: 1 });
    expect(r.code).toBe(1);
    expect(r.calls[0]!.args).toEqual([...prefix('OPENLDR_SESSION'), 'logout']);
    expect(r.calls[0]!.env.OPENLDR_SESSION).toBe(W_SESSION);
    expect(existsSync(h.sessionFile)).toBe(false);

    // With nothing stored, the client still answers.
    const again = h.run(['logout']);
    expect(again.code).toBe(0);
    expect(again.calls[0]!.args).toEqual([...prefix(), 'logout']);
  });

  it('writes nothing outside the temporary home', () => {
    const h = wrapperHost();
    const keyFile = join(h.root, 'key.txt');
    writeFileSync(keyFile, W_KEY);
    h.run(['login', '--username', 'alice'], { input: `${W_PASSWORD}\n`, stdout: W_SESSION });
    h.run(['report', 'list']);
    h.run(['report', 'list'], { env: { OPENLDR_KEY_FILE: keyFile } });
    h.run(['logout']);
    expect(filesUnder(h.work)).toEqual([]);
    expect(filesUnder(h.tmp)).toEqual([]);
    expect(filesUnder(h.home)).toEqual(['.config/', '.config/openldr/', '.config/openldr/docker/']);
  });

  it('passes an argument that holds a newline through whole', () => {
    const h = wrapperHost();
    const r = h.run(['report', 'run', '--param', 'note=line one\nline two']);
    expect(r.calls[0]!.args).toEqual([...prefix(), 'report', 'run', '--param', 'note=line one\nline two']);
  });

  it('keeps a separate session for each install folder under one home', () => {
    const h = wrapperHost();
    const b = h.install('second-install');
    expect(b.sessionFile).not.toBe(h.sessionFile);
    const sessionB = W_SESSION.replace('WRAPPER1', 'WRAPPERB');
    expect(h.run(['login', '--username', 'alice'], { input: `${W_PASSWORD}\n`, stdout: W_SESSION }).code).toBe(0);
    expect(h.run(['login', '--username', 'bob'], { input: `${W_PASSWORD}\n`, stdout: sessionB, wrapper: b.wrapper }).code).toBe(0);
    // Signing in to B did not replace A's session.
    expect(h.run(['report', 'list']).calls[0]!.env.OPENLDR_SESSION).toBe(W_SESSION);
    expect(h.run(['report', 'list'], { wrapper: b.wrapper }).calls[0]!.env.OPENLDR_SESSION).toBe(sessionB);
    // Signing out of B leaves A signed in.
    expect(h.run(['logout'], { wrapper: b.wrapper }).code).toBe(0);
    expect(existsSync(b.sessionFile)).toBe(false);
    expect(h.run(['report', 'list']).calls[0]!.env.OPENLDR_SESSION).toBe(W_SESSION);
  });

  it("never reads or writes a native client's session.json", () => {
    const h = wrapperHost();
    const native = join(h.home, '.config', 'openldr', 'session.json');
    mkdirSync(join(h.home, '.config', 'openldr'), { recursive: true, mode: 0o700 });
    const marker = '{"version":1,"sessions":{"https://lab.example":{"cookie":{"name":"n","value":"nativeMARKER"},"username":"x","savedAt":"x"}}}\n';
    writeFileSync(native, marker, { mode: 0o600 });
    expect(h.run(['login', '--username', 'alice'], { input: `${W_PASSWORD}\n`, stdout: W_SESSION }).code).toBe(0);
    const later = h.run(['report', 'list']);
    expect(later.calls[0]!.env.OPENLDR_SESSION).toBe(W_SESSION);
    expect(h.run(['logout']).code).toBe(0);
    // With no session of its own left, nothing of the native file is handed in.
    expect(h.run(['report', 'list']).calls[0]!.env.OPENLDR_SESSION).toBeUndefined();
    expect(readFileSync(native, 'utf8')).toBe(marker);
    expect(statSync(native).mode & 0o777).toBe(0o600);
  });

  describe('refuses a stored session the CLI would refuse, and calls docker zero times', () => {
    const refused = (h: WrapperHost, message: string) => {
      for (const args of [['report', 'list'], ['whoami']]) {
        const r = h.run(args);
        expect(r.code).toBe(1);
        expect(r.stderr).toBe(`${message}\n`);
        expect(r.calls).toEqual([]);
      }
    };

    it('a file group or others can read', () => {
      const h = wrapperHost();
      storeSession(h);
      chmodSync(h.sessionFile, 0o644);
      refused(h, `Other users can read or change the session file ${h.sessionFile}, so it is not used. Remove it and sign in again.`);
    });

    it('a link, even to a readable file', () => {
      const h = wrapperHost();
      storeSession(h);
      const elsewhere = join(h.root, 'other.json');
      writeFileSync(elsewhere, 'some other file\n', { mode: 0o600 });
      rmSync(h.sessionFile);
      symlinkSync(elsewhere, h.sessionFile);
      refused(h, `The session file ${h.sessionFile} is a link, so it is not used. Remove it and sign in again.`);
    });

    it('something that is not a plain file', () => {
      const h = wrapperHost();
      storeSession(h);
      rmSync(h.sessionFile);
      mkdirSync(h.sessionFile, { mode: 0o700 });
      refused(h, `The session file ${h.sessionFile} is not a plain file, so it is not used. Remove it and sign in again.`);
    });

    it('a folder group or others can read', () => {
      const h = wrapperHost();
      storeSession(h);
      chmodSync(h.sessionDir, 0o755);
      refused(h, `Other users can read or change the session folder ${h.sessionDir}, so it is not used. Remove it and sign in again.`);
    });

    it('a folder that is a link', () => {
      const h = wrapperHost();
      const real = join(h.root, 'real-folder');
      mkdirSync(real, { mode: 0o700 });
      writeFileSync(join(real, h.sessionFile.split('/').at(-1)!), `${W_SESSION}\n`, { mode: 0o600 });
      mkdirSync(join(h.home, '.config', 'openldr'), { recursive: true, mode: 0o700 });
      symlinkSync(real, h.sessionDir);
      refused(h, `The session folder ${h.sessionDir} is a link, so it is not used. Remove it and sign in again.`);
    });

    it.skipIf(process.getuid?.() === 0)('a file that cannot be read', () => {
      const h = wrapperHost();
      storeSession(h);
      chmodSync(h.sessionFile, 0o200);
      refused(h, `The session file ${h.sessionFile} cannot be read, so it is not used. Remove it and sign in again.`);
    });

    it('a file over 64 KiB, which would fail at exec', () => {
      const h = wrapperHost();
      storeSession(h, `${'x'.repeat(65537)}\n`);
      refused(h, `The session file ${h.sessionFile} is too large, so it is not used. Remove it and sign in again.`);
    });
  });

  describe('logout with a stored session it refuses', () => {
    it('removes the file unused, calls docker zero times, and says the session was not ended', () => {
      const h = wrapperHost();
      storeSession(h);
      chmodSync(h.sessionFile, 0o644);
      const r = h.run(['logout']);
      expect(r.code).toBe(1);
      expect(r.stderr).toBe(
        `Other users can read or change the session file ${h.sessionFile}, so it was removed without being used. ` +
        "The session on the server was not ended. It ends by itself after 12 idle hours. Changing the account's password ends its other sessions.\n",
      );
      expect(r.calls).toEqual([]);
      expect(existsSync(h.sessionFile)).toBe(false);
    });

    it('says so when the file could not be removed, through a linked folder', () => {
      const h = wrapperHost();
      const real = join(h.root, 'real-folder');
      mkdirSync(real, { mode: 0o700 });
      const inside = join(real, h.sessionFile.split('/').at(-1)!);
      writeFileSync(inside, `${W_SESSION}\n`, { mode: 0o600 });
      mkdirSync(join(h.home, '.config', 'openldr'), { recursive: true, mode: 0o700 });
      symlinkSync(real, h.sessionDir);
      const r = h.run(['logout']);
      expect(r.code).toBe(1);
      expect(r.stderr).toBe(`The session folder ${h.sessionDir} is a link, so it was not used, and it could not be removed. Remove it yourself.\n`);
      expect(r.calls).toEqual([]);
      // The file the link leads to is left alone.
      expect(readFileSync(inside, 'utf8')).toBe(`${W_SESSION}\n`);
    });
  });

  it('runs docker from its own install folder, wherever it is called from', () => {
    const h = wrapperHost();
    const b = h.install('install-b');
    const aFolder = realpathSync(join(h.root, 'w'));
    // B has a session of its own, which A's wrapper must never hand in.
    const B_MARKER = W_SESSION.replace('WRAPPER1', 'BMARKER1');
    mkdirSync(h.sessionDir, { recursive: true, mode: 0o700 });
    writeFileSync(b.sessionFile, `${B_MARKER}\n`, { mode: 0o600 });
    // A's wrapper, called from inside B's folder, uses A's stack. A has no session, so none goes in.
    const r = h.run(['report', 'list'], { cwd: join(h.root, 'install-b') });
    expect(r.calls[0]!.cwd).toBe(aFolder);
    expect(r.calls[0]!.env.OPENLDR_SESSION).toBeUndefined();
    // A key file named relative to where the caller stood is still found.
    writeFileSync(join(h.work, 'key.txt'), `${W_KEY}\n`);
    const k = h.run(['report', 'list'], { env: { OPENLDR_KEY_FILE: 'key.txt' } });
    expect(k.code).toBe(0);
    expect(k.calls[0]!.env.OPENLDR_KEY).toBe(W_KEY);
    expect(k.calls[0]!.cwd).toBe(aFolder);
    // login and logout too: A's session is stored, handed in and removed, and B's is never touched.
    const inB = { cwd: join(h.root, 'install-b') };
    expect(h.run(['login', '--username', 'alice'], { input: `${W_PASSWORD}\n`, stdout: W_SESSION, ...inB }).calls[0]!.cwd).toBe(aFolder);
    expect(readFileSync(h.sessionFile, 'utf8')).toBe(`${W_SESSION}\n`);
    const out = h.run(['logout'], inB);
    expect(out.calls[0]!.cwd).toBe(aFolder);
    expect(out.calls[0]!.env.OPENLDR_SESSION).toBe(W_SESSION);
    expect(existsSync(h.sessionFile)).toBe(false);
    expect(readFileSync(b.sessionFile, 'utf8')).toBe(`${B_MARKER}\n`);
  });

  // Ruling 77. This replaces a test that pinned the session to the link's own folder, which broke
  // every link to the wrapper from a folder on PATH.
  describe('finds its install folder however it is run', () => {
    /** A host whose first install (folder `w`) has a stored session, and a folder of links. */
    const setup = () => {
      const h = wrapperHost();
      storeSession(h);
      const links = join(h.root, 'links');
      mkdirSync(links);
      return { h, links, install: realpathSync(join(h.root, 'w')) };
    };
    const usedInstall = (r: RunResult, install: string) => {
      expect(r.code).toBe(0);
      expect(r.calls).toHaveLength(1);
      expect(r.calls[0]!.cwd).toBe(install);
      expect(r.calls[0]!.env.OPENLDR_SESSION).toBe(W_SESSION);
    };

    it('./openldr, from the install folder', () => {
      const { h, install } = setup();
      usedInstall(h.run(['report', 'list'], { command: ['./openldr'], cwd: install }), install);
    });

    it('an absolute path, from elsewhere', () => {
      const { h, install } = setup();
      usedInstall(h.run(['report', 'list'], { command: [join(install, 'openldr')] }), install);
    });

    it('sh openldr, from the install folder', () => {
      const { h, install } = setup();
      usedInstall(h.run(['report', 'list'], { command: ['sh', 'openldr'], cwd: install }), install);
    });

    it('a link in another folder, run from the install folder and from elsewhere', () => {
      const { h, links, install } = setup();
      symlinkSync(h.wrapper, join(links, 'openldr'));
      usedInstall(h.run(['report', 'list'], { command: [join(links, 'openldr')], cwd: install }), install);
      usedInstall(h.run(['report', 'list'], { command: [join(links, 'openldr')] }), install);
    });

    it('a link found on PATH', () => {
      const { h, links, install } = setup();
      symlinkSync(h.wrapper, join(links, 'openldr'));
      usedInstall(h.run(['report', 'list'], { command: ['openldr'], pathFirst: links }), install);
    });

    it('a relative link', () => {
      const { h, links, install } = setup();
      symlinkSync('../w/openldr', join(links, 'openldr'));
      usedInstall(h.run(['report', 'list'], { command: [join(links, 'openldr')] }), install);
    });

    it('a link to a link', () => {
      const { h, links, install } = setup();
      symlinkSync(h.wrapper, join(links, 'first'));
      const outer = join(h.root, 'outer');
      mkdirSync(outer);
      symlinkSync('../links/first', join(outer, 'openldr'));
      usedInstall(h.run(['report', 'list'], { command: [join(outer, 'openldr')] }), install);
    });

    it('two links in one folder to two installs use two sessions', () => {
      const { h, links, install } = setup();
      const b = h.install('install-b');
      const B_MARKER = W_SESSION.replace('WRAPPER1', 'BMARKER1');
      writeFileSync(b.sessionFile, `${B_MARKER}\n`, { mode: 0o600 });
      symlinkSync(h.wrapper, join(links, 'openldr-a'));
      symlinkSync(b.wrapper, join(links, 'openldr-b'));
      usedInstall(h.run(['report', 'list'], { command: [join(links, 'openldr-a')] }), install);
      const rb = h.run(['report', 'list'], { command: [join(links, 'openldr-b')] });
      expect(rb.calls[0]!.cwd).toBe(realpathSync(join(h.root, 'install-b')));
      expect(rb.calls[0]!.env.OPENLDR_SESSION).toBe(B_MARKER);
    });

    it('a loop of links ends, and stops with the install-folder message', () => {
      const { h, links } = setup();
      symlinkSync(join(links, 'loop-b'), join(links, 'loop-a'));
      symlinkSync(join(links, 'loop-a'), join(links, 'loop-b'));
      // `sh -c <text> <name>` sets $0 to <name>, so $0 can be a loop that no shell could open.
      const started = Date.now();
      const r = h.run(['report', 'list'], { command: ['sh', '-c', heredoc('WRAPPER'), join(links, 'loop-a')] });
      expect(Date.now() - started).toBeLessThan(15_000);
      expect(r.code).toBe(1);
      expect(r.stderr).toBe(notInstall(links));
      expect(r.calls).toEqual([]);
    });

    it('a copy in a folder with no compose file stops, naming the folder, and hands nothing in', () => {
      const { h, links } = setup();
      const copy = join(links, 'openldr');
      writeFileSync(copy, heredoc('WRAPPER'), { mode: 0o755 });
      const r = h.run(['report', 'list'], { command: [copy] });
      expect(r.code).toBe(1);
      expect(r.stderr).toBe(notInstall(links));
      expect(r.calls).toEqual([]);
    });

    // A copy in another project's folder that has a compose file of its own would otherwise run
    // `docker compose exec api` there and hand an exported key to it.
    it('a copy in a folder with a compose file and no .env stops, and hands nothing in', () => {
      const { h, links } = setup();
      writeFileSync(join(links, 'docker-compose.yml'), 'services: {}\n');
      const copy = join(links, 'openldr');
      writeFileSync(copy, heredoc('WRAPPER'), { mode: 0o755 });
      const r = h.run(['report', 'list'], { command: [copy], env: { OPENLDR_KEY: W_KEY } });
      expect(r.code).toBe(1);
      expect(r.stderr).toBe(notInstall(links));
      expect(r.calls).toEqual([]);
    });

    it('a copy in a folder with a .env and no compose file stops, and hands nothing in', () => {
      const { h, links } = setup();
      writeFileSync(join(links, '.env'), 'SOMETHING=else\n');
      const copy = join(links, 'openldr');
      writeFileSync(copy, heredoc('WRAPPER'), { mode: 0o755 });
      const r = h.run(['report', 'list'], { command: [copy], env: { OPENLDR_KEY: W_KEY } });
      expect(r.code).toBe(1);
      expect(r.stderr).toBe(notInstall(links));
      expect(r.calls).toEqual([]);
    });

    // `ln -sr` makes a relative link like this one. Its `..` must be taken on disk, from the folder the
    // link really is in, not by text from the linked folder it was reached through.
    describe.each(SHELLS)('a relative link reached through a linked folder, under %s', (_name, shell) => {
      /** <root>/a/b/u/bin is a link to <root>/opt/deep/bin, which holds openldr -> ../../../instA/openldr.
       *  By text, a/b/u/bin/../../.. is <root>/a. On disk, opt/deep/bin/../../.. is <root>. */
      const layout = () => {
        const { h } = setup();
        mkdirSync(join(h.root, 'opt', 'deep', 'bin'), { recursive: true });
        mkdirSync(join(h.root, 'a', 'b', 'u'), { recursive: true });
        symlinkSync(join(h.root, 'opt', 'deep', 'bin'), join(h.root, 'a', 'b', 'u', 'bin'));
        const a = h.install('instA');
        symlinkSync('../../../instA/openldr', join(h.root, 'opt', 'deep', 'bin', 'openldr'));
        const A_MARKER = W_SESSION.replace('WRAPPER1', 'AMARKER1');
        writeFileSync(a.sessionFile, `${A_MARKER}\n`, { mode: 0o600 });
        return { h, A_MARKER, link: join(h.root, 'a', 'b', 'u', 'bin', 'openldr'), instA: realpathSync(join(h.root, 'instA')) };
      };

      it('runs the install the link leads to', () => {
        const { h, A_MARKER, link, instA } = layout();
        const r = h.run(['report', 'list'], { command: [...shell, link] });
        expect(r.stderr).toBe('');
        expect(r.code).toBe(0);
        expect(r.calls).toHaveLength(1);
        expect(r.calls[0]!.cwd).toBe(instA);
        expect(r.calls[0]!.env.OPENLDR_SESSION).toBe(A_MARKER);
      });

      it('and not the install the text of the path leads to', () => {
        const { h, A_MARKER, link, instA } = layout();
        const decoy = h.install('a/instA');
        const DECOY_MARKER = W_SESSION.replace('WRAPPER1', 'DECOYMK1');
        writeFileSync(decoy.sessionFile, `${DECOY_MARKER}\n`, { mode: 0o600 });
        const r = h.run(['report', 'list'], { command: [...shell, link] });
        expect(r.code).toBe(0);
        expect(r.calls).toHaveLength(1);
        expect(r.calls[0]!.cwd).toBe(instA);
        expect(r.calls[0]!.env.OPENLDR_SESSION).toBe(A_MARKER);
      });
    });

    it('with no readlink on PATH, says only its own message', () => {
      const { h, links } = setup();
      symlinkSync(h.wrapper, join(links, 'openldr'));
      // A PATH of the tools the wrapper uses, without readlink.
      const tools = join(h.root, 'tools');
      mkdirSync(tools);
      for (const t of ['dirname', 'cksum', 'ls', 'cat', 'wc', 'tr', 'id', 'head']) {
        const at = spawnSync('sh', ['-c', `command -v ${t}`], { encoding: 'utf8' }).stdout.trim();
        symlinkSync(at, join(tools, t));
      }
      const r = h.run(['report', 'list'], { command: [SH_PATH, join(links, 'openldr')], env: { PATH: `${join(h.root, 'bin')}:${tools}` } });
      expect(r.code).toBe(1);
      // readlink is missing, so the loop stops at the link, whose folder is not an install.
      expect(r.stderr).toBe(notInstall(links));
      expect(r.calls).toEqual([]);
    });
  });

  it('after a failed login, says what a --session-out refusal means', () => {
    const h = wrapperHost();
    const r = h.run(['login', '--username', 'alice'], { input: `${W_PASSWORD}\n`, exit: 1 });
    expect(r.code).toBe(1);
    expect(r.stderr).toBe('If the message names --session-out, the images are older than this wrapper. Upgrade them first.\n');
  });

  it('a login it cannot store ends that session on the server', () => {
    const h = wrapperHost();
    // The folder the session goes in cannot be made.
    mkdirSync(join(h.home, '.config'));
    mkdirSync(join(h.home, '.config', 'openldr'), { mode: 0o500 });
    try {
      const r = h.run(['login', '--username', 'alice'], { input: `${W_PASSWORD}\n`, stdout: W_SESSION });
      expect(r.code).toBe(1);
      expect(r.stderr).toContain(`Cannot write the session file ${h.sessionFile}, so the session was ended.`);
      expect(r.calls).toHaveLength(2);
      expect(r.calls[1]!.args).toEqual([...prefix('OPENLDR_SESSION'), 'logout']);
      expect(r.calls[1]!.env.OPENLDR_SESSION).toBe(W_SESSION);
      expect(r.calls[1]!.args.join(' ')).not.toContain(W_COOKIE);
    } finally {
      chmodSync(join(h.home, '.config', 'openldr'), 0o700);
    }
  });

  it('a login whose answer is not a session stores nothing', () => {
    const h = wrapperHost();
    const r = h.run(['login', '--username', 'alice'], { input: `${W_PASSWORD}\n`, stdout: 'Signed in, but this is not a session' });
    expect(r.code).toBe(1);
    expect(r.stderr).toBe('The sign-in gave an answer this script did not expect, so nothing was stored.\n');
    expect(existsSync(join(h.home, '.config'))).toBe(false);
  });

  it('a temporary file left by an earlier run with the same process id does not end a good login', async () => {
    const h = wrapperHost();
    h.resetCalls();
    storeSession(h, 'old\n');
    // The fake docker waits for standard input to end, so the stale file is in place before the
    // wrapper reaches the store. $$ in the wrapper is this child's process id.
    const child = spawn('sh', [h.wrapper, 'login', '--username', 'alice'], { cwd: h.work, env: h.envFor({ stdout: W_SESSION }) });
    const stale = join(h.sessionDir, `.${h.sessionFile.split('/').at(-1)}.${child.pid}.tmp`);
    writeFileSync(stale, 'left over\n', { mode: 0o600 });
    let stderr = '';
    child.stderr.on('data', (c: Buffer) => { stderr += c.toString('utf8'); });
    const code = await new Promise<number | null>((done) => { child.on('close', done); child.stdin.end(`${W_PASSWORD}\n`); });
    expect(stderr).toBe('');
    expect(code).toBe(0);
    expect(h.calls()).toHaveLength(1);
    expect(readFileSync(h.sessionFile, 'utf8')).toBe(`${W_SESSION}\n`);
    expect(existsSync(stale)).toBe(false);
  });

  it('logout --help is passed through and keeps the session', () => {
    const h = wrapperHost();
    storeSession(h);
    const r = h.run(['logout', '--help'], { stdout: 'Usage: openldr logout' });
    expect(r.code).toBe(0);
    // Help runs like any other command: the session is handed in, and nothing is removed.
    expect(r.calls[0]!.args).toEqual([...prefix('OPENLDR_SESSION'), 'logout', '--help']);
    expect(readFileSync(h.sessionFile, 'utf8')).toBe(`${W_SESSION}\n`);
  });

  it('turns tracing off, so sh -x prints no password, session or key', () => {
    const h = wrapperHost();
    const keyFile = join(h.root, 'key.txt');
    writeFileSync(keyFile, `${W_KEY}\n`);
    const runs = [
      h.run(['login', '--username', 'alice'], { shArgs: ['-x'], input: `${W_PASSWORD}\n`, stdout: W_SESSION }),
      h.run(['report', 'list'], { shArgs: ['-x'] }),
      h.run(['report', 'list'], { shArgs: ['-x'], env: { OPENLDR_KEY_FILE: keyFile } }),
      h.run(['logout'], { shArgs: ['-x'] }),
    ];
    // The session was stored and handed in, and the key reached docker: tracing off changed nothing else.
    expect(runs.map((r) => r.code)).toEqual([0, 0, 0, 0]);
    expect(runs[1]!.calls[0]!.env.OPENLDR_SESSION).toBe(W_SESSION);
    expect(runs[2]!.calls[0]!.env.OPENLDR_KEY).toBe(W_KEY);
    for (const r of runs) {
      expect(r.stderr).toContain('Tracing is off: this script handles a password and keys.');
      for (const secret of [W_PASSWORD.trim(), W_COOKIE, W_KEY]) expect(r.stdout + r.stderr, secret).not.toContain(secret);
    }
  });

  describe('key file checks, as the CLI makes them', () => {
    it('drops a trailing carriage return and newline, and blanks around the key', () => {
      const h = wrapperHost();
      for (const text of [`${W_KEY}\r\n`, `\n  ${W_KEY} \n\n`]) {
        const keyFile = join(h.root, 'key.txt');
        writeFileSync(keyFile, text);
        const r = h.run(['report', 'list'], { env: { OPENLDR_KEY_FILE: keyFile } });
        expect(r.code).toBe(0);
        expect(r.calls[0]!.env.OPENLDR_KEY).toBe(W_KEY);
      }
    });

    it('refuses a file over 4096 bytes, naming it', () => {
      const h = wrapperHost();
      const keyFile = join(h.root, 'big-key.txt');
      writeFileSync(keyFile, 'k'.repeat(4097));
      const r = h.run(['report', 'list'], { env: { OPENLDR_KEY_FILE: keyFile } });
      expect(r.code).toBe(1);
      expect(r.stderr).toBe(`The key file named by OPENLDR_KEY_FILE is too large to hold a key: ${keyFile}\n`);
      expect(r.calls).toEqual([]);
    });

    it('checks the size of a key read from a named pipe too, which has no size before it is read', () => {
      const h = wrapperHost();
      const fifo = join(h.root, 'key.fifo');
      expect(spawnSync('mkfifo', [fifo]).status).toBe(0);
      // A background printf writes the pipe while the wrapper reads it.
      const viaPipe = (text: string) => {
        h.resetCalls();
        const r = spawnSync('sh', ['-c', 'printf %s "$FAKE_KEY_TEXT" > "$1" & exec sh "$2" report list', 'sh', fifo, h.wrapper], {
          cwd: h.work, encoding: 'utf8', input: '',
          env: h.envFor({ env: { OPENLDR_KEY_FILE: fifo, FAKE_KEY_TEXT: text } }),
        });
        return { code: r.status, stderr: r.stderr, calls: h.calls() };
      };
      const big = viaPipe('k'.repeat(4097));
      expect(big.stderr).toBe(`The key file named by OPENLDR_KEY_FILE is too large to hold a key: ${fifo}\n`);
      expect(big.code).toBe(1);
      expect(big.calls).toEqual([]);
      const ok = viaPipe(`${W_KEY}\n`);
      expect(ok.code).toBe(0);
      expect(ok.calls[0]!.env.OPENLDR_KEY).toBe(W_KEY);
    });

    it('reads at most 4097 bytes, so /dev/zero is refused rather than read forever', () => {
      const h = wrapperHost();
      const started = Date.now();
      const r = h.run(['report', 'list'], { env: { OPENLDR_KEY_FILE: '/dev/zero' } });
      expect(Date.now() - started).toBeLessThan(15_000);
      expect(r.code).toBe(1);
      expect(r.stderr).toBe('The key file named by OPENLDR_KEY_FILE is too large to hold a key: /dev/zero\n');
      expect(r.calls).toEqual([]);
    });

    it('refuses a lone carriage return inside the key as more than one line', () => {
      const h = wrapperHost();
      const keyFile = join(h.root, 'cr-key.txt');
      writeFileSync(keyFile, `${W_KEY}\r${W_KEY}\n`);
      const r = h.run(['report', 'list'], { env: { OPENLDR_KEY_FILE: keyFile } });
      expect(r.code).toBe(1);
      expect(r.stderr).toBe(`The key file named by OPENLDR_KEY_FILE holds more than one line: ${keyFile}\n`);
      expect(r.calls).toEqual([]);
    });

    it('refuses a file with more than one line, naming it', () => {
      const h = wrapperHost();
      const keyFile = join(h.root, 'two-keys.txt');
      writeFileSync(keyFile, `${W_KEY}\r\n${W_KEY}\n`);
      const r = h.run(['report', 'list'], { env: { OPENLDR_KEY_FILE: keyFile } });
      expect(r.code).toBe(1);
      expect(r.stderr).toBe(`The key file named by OPENLDR_KEY_FILE holds more than one line: ${keyFile}\n`);
      expect(r.calls).toEqual([]);
    });
  });
});

/**
 * install.sh --wrapper-only, run for real with bash against a temporary install folder. A fake
 * `curl` and `wget` record any call, so the test can show nothing was downloaded; a fake `docker`
 * records any call too.
 */
function wrapperOnly(
  args: string[], folder: (dir: string) => void,
  how: {
    piped?: 'sh' | 'bash'; uname?: string; staleTempFolder?: boolean;
    /** The shell that runs the installer file; bash by default. */
    shell?: 'sh' | 'bash';
    /** More fake tools: name to script text, with {dir} and {rec} filled in. */
    tools?: Record<string, string>;
  } = {},
): { code: number; out: string; dir: string; cwd: string; called: string[] } {
  const root = tempDir('openldr-wrapper-only-');
  const bin = join(root, 'bin');
  const dir = join(root, 'install');
  const cwd = join(root, 'cwd');
  const rec = join(root, 'rec');
  for (const d of [bin, dir, cwd, rec]) mkdirSync(d);
  folder(dir);
  for (const tool of ['curl', 'wget', 'docker']) {
    writeFileSync(join(bin, tool), `#!/bin/sh\necho "${tool} $*" >> "${rec}/called"\nexit 1\n`);
    chmodSync(join(bin, tool), 0o755);
  }
  // A fake uname, to make the installer write openldr.ps1 as it does under Git Bash.
  if (how.uname) {
    writeFileSync(join(bin, 'uname'), `#!/bin/sh\necho ${how.uname}\n`);
    chmodSync(join(bin, 'uname'), 0o755);
  }
  for (const [tool, text] of Object.entries(how.tools ?? {})) {
    writeFileSync(join(bin, tool), text.replaceAll('{dir}', dir).replaceAll('{rec}', rec), { mode: 0o755 });
  }
  const installer = join(REPO, 'install/install.sh').replace(/\\/g, '/');
  const words = args.map((a) => a.replace('{dir}', dir));
  // Piped, as the docs show it: `curl ... | bash -s -- --wrapper-only --dir .`, from a local copy.
  const [cmd, argv, input] = how.piped
    ? [how.piped === 'sh' ? 'sh' : BASH, ['-s', '--', ...words], readFileSync(installer, 'utf8')]
    : how.staleTempFolder
      ? ['sh', ['-c', 'd=$1; shift; mkdir -- "$d/.openldr.$$.tmp" && exec "$@"', 'sh', dir, BASH, installer, ...words], '']
      : [how.shell === 'sh' ? 'sh' : BASH, [installer, ...words], ''];
  const r = spawnSync(cmd, argv, {
    cwd,
    encoding: 'utf8',
    input,
    env: { ...process.env, PATH: `${toPosix(bin)}:${process.env.PATH ?? ''}`, DOCKER_HOST: 'tcp://127.0.0.1:1', OPENLDR_REPO_RAW: 'file:///nowhere' },
  });
  const called = existsSync(join(rec, 'called')) ? readFileSync(join(rec, 'called'), 'utf8').trim().split('\n') : [];
  return { code: r.status ?? 1, out: `${r.stdout}${r.stderr}`, dir, cwd, called };
}

describe.skipIf(platform() === 'win32')('install.sh --wrapper-only', () => {
  const ENV_MARKER = 'OPENLDR_VERSION=0.1.8\nAUTH_ADAPTER=local\n# kept as is\n';
  const COMPOSE_MARKER = 'services:\n  api:\n    image: kept-as-is\n';
  const GARAGE_MARKER = '# a local edit that must survive\n';
  const install = (dir: string) => {
    writeFileSync(join(dir, '.env'), ENV_MARKER);
    writeFileSync(join(dir, 'docker-compose.yml'), COMPOSE_MARKER);
    mkdirSync(join(dir, 'config'));
    writeFileSync(join(dir, 'config', 'garage.toml'), GARAGE_MARKER);
    writeFileSync(join(dir, 'openldr'), '#!/bin/sh\nexec docker compose exec -T api node /app/cli/dist/index.js "$@"\n', { mode: 0o644 });
  };

  it('replaces the wrapper, makes it executable, and changes nothing else', () => {
    const r = wrapperOnly(['--wrapper-only', '--dir', '{dir}'], install);
    expect(r.code).toBe(0);
    expect(r.out).toContain(`Rewrote the openldr wrapper in ${r.dir}. Nothing else was changed.`);
    expect(readFileSync(join(r.dir, 'openldr'), 'utf8')).toBe(heredoc('WRAPPER'));
    expect(statSync(join(r.dir, 'openldr')).mode & 0o111).not.toBe(0);
    expect(readFileSync(join(r.dir, '.env'), 'utf8')).toBe(ENV_MARKER);
    expect(readFileSync(join(r.dir, 'docker-compose.yml'), 'utf8')).toBe(COMPOSE_MARKER);
    expect(readFileSync(join(r.dir, 'config', 'garage.toml'), 'utf8')).toBe(GARAGE_MARKER);
    expect(filesUnder(r.dir)).toEqual(['.env', 'config/', 'config/garage.toml', 'docker-compose.yml', 'openldr']);
    // Nothing downloaded, and Docker never asked.
    expect(r.called).toEqual([]);
  });

  it('refuses without --dir, and makes no install folder', () => {
    const r = wrapperOnly(['--wrapper-only'], install);
    expect(r.code).toBe(2);
    expect(r.out).toContain('--wrapper-only needs --dir <the install folder>');
    expect(filesUnder(r.cwd)).toEqual([]);
    expect(r.called).toEqual([]);
  });

  it('refuses a folder that is not an OpenLDR install', () => {
    const noCompose = wrapperOnly(['--wrapper-only', '--dir', '{dir}'], (dir) => writeFileSync(join(dir, '.env'), ENV_MARKER));
    expect(noCompose.code).toBe(2);
    expect(noCompose.out).toContain(`${noCompose.dir} is not an OpenLDR install folder: it has no .env or no docker-compose.yml.`);
    expect(filesUnder(noCompose.dir)).toEqual(['.env']);
    const empty = wrapperOnly(['--wrapper-only', '--dir', '{dir}'], () => {});
    expect(empty.code).toBe(2);
    expect(filesUnder(empty.dir)).toEqual([]);
    expect([...noCompose.called, ...empty.called]).toEqual([]);
  });

  it.each(['sh', 'bash'] as const)('works piped into %s -s, as the docs show it', (piped) => {
    const r = wrapperOnly(['--wrapper-only', '--dir', '{dir}'], install, { piped });
    expect(r.code).toBe(0);
    expect(readFileSync(join(r.dir, 'openldr'), 'utf8')).toBe(heredoc('WRAPPER'));
    expect(readFileSync(join(r.dir, '.env'), 'utf8')).toBe(ENV_MARKER);
    expect(filesUnder(r.dir)).toEqual(['.env', 'config/', 'config/garage.toml', 'docker-compose.yml', 'openldr']);
    expect(r.called).toEqual([]);
  });

  it('refuses any other option, naming it', () => {
    for (const extra of [['--auth', 'bogus'], ['--no-start'], ['--version', '9.9.9']]) {
      const r = wrapperOnly(['--wrapper-only', '--dir', '{dir}', ...extra], install);
      expect(r.code).toBe(2);
      expect(r.out).toContain(`--wrapper-only takes no other option than --dir (got ${extra[0]}).`);
      expect(readFileSync(join(r.dir, 'openldr'), 'utf8')).not.toBe(heredoc('WRAPPER'));
      expect(r.called).toEqual([]);
    }
  });

  it('replaces a read-only wrapper', () => {
    const r = wrapperOnly(['--wrapper-only', '--dir', '{dir}'], (dir) => {
      install(dir);
      chmodSync(join(dir, 'openldr'), 0o444);
    });
    expect(r.code).toBe(0);
    expect(readFileSync(join(r.dir, 'openldr'), 'utf8')).toBe(heredoc('WRAPPER'));
    expect(statSync(join(r.dir, 'openldr')).mode & 0o111).not.toBe(0);
  });

  it('replaces a linked wrapper with a real file and leaves the target alone', () => {
    let target = '';
    const r = wrapperOnly(['--wrapper-only', '--dir', '{dir}'], (dir) => {
      install(dir);
      target = join(dir, '..', 'elsewhere.txt');
      writeFileSync(target, 'marker: not a wrapper\n', { mode: 0o640 });
      rmSync(join(dir, 'openldr'));
      symlinkSync(target, join(dir, 'openldr'));
    });
    expect(r.code).toBe(0);
    expect(lstatSync(join(r.dir, 'openldr')).isSymbolicLink()).toBe(false);
    expect(readFileSync(join(r.dir, 'openldr'), 'utf8')).toBe(heredoc('WRAPPER'));
    expect(readFileSync(target, 'utf8')).toBe('marker: not a wrapper\n');
    expect(statSync(target).mode & 0o777).toBe(0o640);
  });

  it.skipIf(process.getuid?.() === 0)('a failed write leaves the old wrapper as it was and no temporary file', () => {
    const OLD = '#!/bin/sh\nexec docker compose exec -T api node /app/cli/dist/index.js "$@"\n';
    let dirOf = '';
    const r = wrapperOnly(['--wrapper-only', '--dir', '{dir}'], (dir) => {
      install(dir);
      dirOf = dir;
      chmodSync(dir, 0o555);
    });
    try {
      expect(r.code).toBe(1);
      expect(r.out).toContain(`Could not write ${r.dir}/openldr. The wrapper that was there is unchanged.`);
      expect(readFileSync(join(r.dir, 'openldr'), 'utf8')).toBe(OLD);
      expect(filesUnder(r.dir)).toEqual(['.env', 'config/', 'config/garage.toml', 'docker-compose.yml', 'openldr']);
    } finally {
      chmodSync(dirOf, 0o755);
    }
  });

  it('replaces a link to a folder with a real file, and writes nothing into that folder', () => {
    let target = '';
    const r = wrapperOnly(['--wrapper-only', '--dir', '{dir}'], (dir) => {
      install(dir);
      target = join(dir, '..', 'a-folder');
      mkdirSync(target);
      rmSync(join(dir, 'openldr'));
      symlinkSync(target, join(dir, 'openldr'));
    });
    expect(r.code).toBe(0);
    expect(lstatSync(join(r.dir, 'openldr')).isFile()).toBe(true);
    expect(readFileSync(join(r.dir, 'openldr'), 'utf8')).toBe(heredoc('WRAPPER'));
    expect(readdirSync(target)).toEqual([]);
  });

  // The fake rm and mv below are found on PATH under sh (dash here) and bash. busybox sh runs its own
  // rm and mv as built-ins and never looks on PATH, so these tests prove nothing about busybox.
  const REAL_RM = platform() === 'win32' ? '' : onPath('rm').stdout.trim();
  /** An rm that refuses, and records, any call that names the wrapper. Any other call goes to rm. */
  const RM_GUARD = [
    '#!/bin/sh',
    'for a in "$@"; do',
    '  if [ "$a" = "{dir}/openldr" ]; then echo "rm $*" >> "{rec}/called"; exit 1; fi',
    'done',
    `exec '${REAL_RM}' "$@"`,
    '',
  ].join('\n');
  const MV_FAILS = '#!/bin/sh\necho "mv $*" >> "{rec}/called"\nexit 1\n';
  const INSTALL_FILES = ['.env', 'config/', 'config/garage.toml', 'docker-compose.yml', 'openldr'];

  describe.each(['sh', 'bash'] as const)('when the old wrapper is a link, under %s', (shell) => {
    it.each(['a file', 'nothing'] as const)('a link to %s is replaced by the rename alone, never removed first', (to) => {
      let target = '';
      const r = wrapperOnly(['--wrapper-only', '--dir', '{dir}'], (dir) => {
        install(dir);
        target = join(dir, '..', 'elsewhere.txt');
        if (to === 'a file') writeFileSync(target, 'marker: not a wrapper\n');
        rmSync(join(dir, 'openldr'));
        symlinkSync(target, join(dir, 'openldr'));
      }, { shell, tools: { rm: RM_GUARD } });
      expect(r.called).toEqual([]);
      expect(r.code).toBe(0);
      expect(lstatSync(join(r.dir, 'openldr')).isFile()).toBe(true);
      expect(readFileSync(join(r.dir, 'openldr'), 'utf8')).toBe(heredoc('WRAPPER'));
      if (to === 'a file') expect(readFileSync(target, 'utf8')).toBe('marker: not a wrapper\n');
      else expect(existsSync(target)).toBe(false);
      expect(filesUnder(r.dir)).toEqual(INSTALL_FILES);
    });

    it('a failed rename after removing a link to a folder keeps the new wrapper and says where it is', () => {
      let target = '';
      const r = wrapperOnly(['--wrapper-only', '--dir', '{dir}'], (dir) => {
        install(dir);
        target = join(dir, '..', 'a-folder');
        mkdirSync(target);
        rmSync(join(dir, 'openldr'));
        symlinkSync(target, join(dir, 'openldr'));
      }, { shell, tools: { mv: MV_FAILS } });
      expect(r.code).toBe(1);
      const temps = readdirSync(r.dir).filter((f) => /^\.openldr\.\d+\.tmp$/.test(f));
      expect(temps).toHaveLength(1);
      const temp = join(r.dir, temps[0]!);
      expect(readFileSync(temp, 'utf8')).toBe(heredoc('WRAPPER'));
      expect(r.out).toContain(
        `Could not write ${r.dir}/openldr. The link that was there was removed. The new wrapper is in ${temp}. Rename it to ${r.dir}/openldr.`,
      );
      expect(r.out).not.toContain('unchanged');
      expect(() => lstatSync(join(r.dir, 'openldr'))).toThrow();
      expect(readdirSync(target)).toEqual([]);
      expect(r.called).toEqual([`mv -f ${temp} ${r.dir}/openldr`]);
    });

    it('a link to a folder that cannot be removed stops with the could-not-write message and keeps the link', () => {
      let target = '';
      const r = wrapperOnly(['--wrapper-only', '--dir', '{dir}'], (dir) => {
        install(dir);
        target = join(dir, '..', 'a-folder');
        mkdirSync(target);
        rmSync(join(dir, 'openldr'));
        symlinkSync(target, join(dir, 'openldr'));
      }, { shell, tools: { rm: RM_GUARD } });
      expect(r.code).toBe(1);
      expect(r.out).toContain(`Could not write ${r.dir}/openldr. The wrapper that was there is unchanged.`);
      expect(r.out).not.toContain('Rewrote the openldr wrapper');
      expect(lstatSync(join(r.dir, 'openldr')).isSymbolicLink()).toBe(true);
      expect(readdirSync(target)).toEqual([]);
      // The temporary file is gone.
      expect(filesUnder(r.dir)).toEqual(INSTALL_FILES);
      expect(r.called).toEqual([`rm -f ${r.dir}/openldr`]);
    });
  });

  it('refuses a real folder named openldr, writes nothing into it, and leaves no temporary file', () => {
    const r = wrapperOnly(['--wrapper-only', '--dir', '{dir}'], (dir) => {
      install(dir);
      rmSync(join(dir, 'openldr'));
      mkdirSync(join(dir, 'openldr'));
    });
    expect(r.code).not.toBe(0);
    expect(r.out).toContain(`${r.dir}/openldr is a folder, not the wrapper. Remove or rename it, then run the installer again.`);
    expect(r.out).not.toContain('Rewrote the openldr wrapper');
    expect(readdirSync(join(r.dir, 'openldr'))).toEqual([]);
    expect(filesUnder(r.dir)).toEqual(['.env', 'config/', 'config/garage.toml', 'docker-compose.yml', 'openldr/']);
  });

  it('a stale folder with the temporary file\'s name stops with the could-not-write message', () => {
    // The temporary name holds the installer's process id. A shell makes the folder under its own $$
    // and then execs the installer, which keeps that process id.
    const r = wrapperOnly(['--wrapper-only', '--dir', '{dir}'], install, { staleTempFolder: true });
    expect(r.code).toBe(1);
    expect(r.out).toContain(`Could not write ${r.dir}/openldr. The wrapper that was there is unchanged.`);
    expect(r.out).not.toContain('Is a directory');
    expect(readFileSync(join(r.dir, 'openldr'), 'utf8')).not.toBe(heredoc('WRAPPER'));
  });

  it('replaces a link to a folder named openldr.ps1 the same way where it writes one', () => {
    let target = '';
    const r = wrapperOnly(['--wrapper-only', '--dir', '{dir}'], (dir) => {
      install(dir);
      target = join(dir, '..', 'a-ps1-folder');
      mkdirSync(target);
      symlinkSync(target, join(dir, 'openldr.ps1'));
    }, { uname: 'MINGW64_NT-10.0-19045' });
    expect(r.code).toBe(0);
    expect(lstatSync(join(r.dir, 'openldr.ps1')).isFile()).toBe(true);
    expect(readFileSync(join(r.dir, 'openldr.ps1'), 'utf8')).toBe(heredoc('PSWRAPPER'));
    expect(readdirSync(target)).toEqual([]);
  });

  it('replaces a linked openldr.ps1 the same way where it writes one', () => {
    let target = '';
    const r = wrapperOnly(['--wrapper-only', '--dir', '{dir}'], (dir) => {
      install(dir);
      target = join(dir, '..', 'elsewhere.ps1');
      writeFileSync(target, 'marker\n', { mode: 0o640 });
      symlinkSync(target, join(dir, 'openldr.ps1'));
    }, { uname: 'MINGW64_NT-10.0-19045' });
    expect(r.code).toBe(0);
    expect(lstatSync(join(r.dir, 'openldr.ps1')).isSymbolicLink()).toBe(false);
    expect(readFileSync(join(r.dir, 'openldr.ps1'), 'utf8')).toBe(heredoc('PSWRAPPER'));
    expect(readFileSync(target, 'utf8')).toBe('marker\n');
    expect(statSync(target).mode & 0o777).toBe(0o640);
    expect(filesUnder(r.dir)).toEqual(['.env', 'config/', 'config/garage.toml', 'docker-compose.yml', 'openldr', 'openldr.ps1']);
  });
});

// Central management slice 5: `--self-update` adds the Docker update helper's overlay.
describe('install.sh --self-update', () => {
  const envOf = (dir: string) => readFileSync(join(dir, '.env'), 'utf8');

  it('a new install gets the overlay, the install folder and COMPOSE_FILE in .env', () => {
    const r = installSh(['--no-start', '--auth', 'local', '--self-update']);
    expect(r.code, r.out).toBe(0);
    expect(existsSync(join(r.dir, 'docker-compose.updater.yml'))).toBe(true);
    expect(envOf(r.dir)).toMatch(/^COMPOSE_FILE=docker-compose\.yml:docker-compose\.updater\.yml$/m);
    expect(envOf(r.dir)).toContain(`OPENLDR_INSTALL_DIR=${realpathSync(r.dir)}`);
  });

  it('an existing install keeps its other .env lines and its other overlays', () => {
    const existing = 'AUTH_ADAPTER=local\nKEEP_ME=yes\nCOMPOSE_FILE=docker-compose.yml:docker-compose.local.yml\nINTERNAL_DATABASE_URL=postgres://openldr:pw@postgres:5432/openldr\nTARGET_DATABASE_URL=postgres://openldr:pw@postgres:5432/openldr_target\n';
    const r = installSh(['--no-start', '--auth', 'local', '--self-update'], existing);
    expect(r.code, r.out).toBe(0);
    expect(envOf(r.dir)).toContain('KEEP_ME=yes');
    expect(envOf(r.dir)).toMatch(/^COMPOSE_FILE=docker-compose\.yml:docker-compose\.local\.yml:docker-compose\.updater\.yml$/m);
    const again = installSh(['--no-start', '--auth', 'local', '--self-update'], undefined, {}, r.dir);
    expect(again.code, again.out).toBe(0);
    expect(envOf(r.dir).match(/^COMPOSE_FILE=/gm)).toHaveLength(1);
    expect(envOf(r.dir)).toMatch(/^COMPOSE_FILE=docker-compose\.yml:docker-compose\.local\.yml:docker-compose\.updater\.yml$/m);
  });

  it('starts the stack from the COMPOSE_FILE list in .env, which names the overlay', () => {
    const r = installSh(['--auth', 'local', '--self-update', '--ready-timeout', '0']);
    const up = r.out.split('\n').find((l) => /FAKE-DOCKER: compose .*up -d/.test(l)) ?? '';
    expect(up, r.out).toMatch(/FAKE-DOCKER: compose +up -d/);
    expect(envOf(r.dir)).toMatch(/^COMPOSE_FILE=docker-compose\.yml:docker-compose\.updater\.yml$/m);
  });

  it('an existing install starts with the overlays its .env lists, not explicit -f flags that would drop them (Codex #792)', () => {
    const existing = 'AUTH_ADAPTER=local\nCOMPOSE_FILE=docker-compose.yml:docker-compose.local.yml\nINTERNAL_DATABASE_URL=postgres://openldr:pw@postgres:5432/openldr\nTARGET_DATABASE_URL=postgres://openldr:pw@postgres:5432/openldr_target\n';
    const r = installSh(['--auth', 'local', '--self-update', '--ready-timeout', '0'], existing);
    const up = r.out.split('\n').find((l) => /FAKE-DOCKER: compose .*up -d/.test(l)) ?? '';
    expect(up, r.out).not.toMatch(/ -f /);
    expect(envOf(r.dir)).toMatch(/^COMPOSE_FILE=docker-compose\.yml:docker-compose\.local\.yml:docker-compose\.updater\.yml$/m);
  });

  it('an existing install whose saved warehouse is not the bundled Postgres is refused, with its .env untouched (Codex #792)', () => {
    const internal = 'INTERNAL_DATABASE_URL=postgres://openldr:pw@postgres:5432/openldr\n';
    const target = 'TARGET_DATABASE_URL=postgres://openldr:pw@postgres:5432/openldr_target\n';
    for (const existing of [
      `AUTH_ADAPTER=local\nTARGET_STORE_ADAPTER=mysql\n${internal}`,
      `AUTH_ADAPTER=local\nTARGET_STORE_ADAPTER=pg\n${internal}TARGET_DATABASE_URL=postgres://u:p@warehouse.lab:5432/openldr_target\n`,
      // Codex #794: a missing target, an internal database elsewhere, a host hidden after an @.
      `AUTH_ADAPTER=local\nTARGET_STORE_ADAPTER=pg\n${internal}`,
      `AUTH_ADAPTER=local\nTARGET_STORE_ADAPTER=pg\nINTERNAL_DATABASE_URL=postgres://openldr:pw@db.lab:5432/openldr\n${target}`,
      `AUTH_ADAPTER=local\nTARGET_STORE_ADAPTER=pg\n${internal}TARGET_DATABASE_URL=postgres://u:p@postgres@warehouse.lab:5432/t\n`,
      `AUTH_ADAPTER=local\nTARGET_STORE_ADAPTER=pg\n${internal}TARGET_DATABASE_URL=mysql://u:p@postgres:3306/t\n`,
    ]) {
      const r = installSh(['--no-start', '--auth', 'local', '--self-update'], existing);
      expect(r.code).not.toBe(0);
      expect(r.out).toContain('Self-update needs the warehouse on the bundled Postgres');
      expect(envOf(r.dir)).toBe(existing);
    }
  });

  it('is refused on a host that is not Linux, and with a SQL Server or MySQL warehouse, before anything is written', () => {
    const mac = installSh(['--no-start', '--auth', 'local', '--self-update'], undefined, { FAKE_UNAME: 'Darwin' });
    expect(mac.code).not.toBe(0);
    expect(mac.out).toContain('Self-update for Docker runs on Linux hosts only in this release.');
    expect(existsSync(join(mac.dir, '.env'))).toBe(false);
    const mssql = installSh(['--no-start', '--auth', 'local', '--self-update', '--mssql-demo']);
    expect(mssql.code).not.toBe(0);
    expect(mssql.out).toContain('Self-update needs the warehouse on the bundled Postgres');
  });
});

describe('the openldr.ps1 wrapper (unproven: nothing here runs PowerShell)', () => {
  const fromSh = heredoc('PSWRAPPER');
  const ps1 = readFileSync(join(REPO, 'install/install.ps1'), 'utf8');
  const fromPs1 = (() => {
    const m = /\$wrapper = @'\r?\n([\s\S]*?)\r?\n'@/.exec(ps1);
    if (!m) throw new Error("no $wrapper = @' here-string in install/install.ps1");
    return `${m[1]!.replace(/\r\n/g, '\n')}\n`;
  })();

  it('is the same text in install.sh and install.ps1', () => {
    expect(fromSh).toBe(fromPs1);
  });

  it('hands the key, the address and the plain-HTTP setting in by name, and keeps the fixed path', () => {
    for (const name of ['OPENLDR_KEY', 'OPENLDR_URL', 'OPENLDR_ALLOW_PLAIN_HTTP']) expect(fromSh).toContain(`'${name}'`);
    expect(fromSh).toContain('docker compose exec -T @pass -w / api node /app/cli/dist/index.js $args');
    expect(fromSh).not.toMatch(/\$env:OPENLDR_KEY\b/);
  });

  it('answers login with one line about access keys and exit 1', () => {
    expect(fromSh).toContain('On Windows the CLI signs in with an access key. Set it in OPENLDR_KEY.');
    expect(fromSh).toMatch(/'login'[\s\S]*?exit 1/);
  });

  it('stops when OPENLDR_KEY_FILE is set and OPENLDR_KEY is not, before docker runs', () => {
    const check = fromSh.indexOf('(Test-Path Env:OPENLDR_KEY_FILE) -and -not (Test-Path Env:OPENLDR_KEY)');
    expect(check).toBeGreaterThan(-1);
    const rest = fromSh.slice(check);
    expect(rest).toMatch(/^[^\n]*\n {2}\[Console\]::Error\.WriteLine\('OPENLDR_KEY_FILE is not read on Windows\. Set OPENLDR_KEY\.'\)\n {2}exit 1\n/m);
    expect(check).toBeLessThan(fromSh.indexOf('docker compose exec'));
  });

  // A copy in another project's folder would otherwise run `docker compose exec api` there and hand
  // an exported OPENLDR_KEY to that project's api. Read, not run: nothing here runs PowerShell.
  it('stops with the sh wrapper\'s message when it is not beside a .env and a docker-compose.yml, before docker runs', () => {
    const shMessage = /say "(This script must stay in its install folder, or be a link to it\. \$here has no \.env or no docker-compose\.yml\.)"/.exec(heredoc('WRAPPER'));
    expect(shMessage).not.toBeNull();
    const check = fromSh.indexOf("(Test-Path -LiteralPath (Join-Path $here '.env') -PathType Leaf)");
    expect(check).toBeGreaterThan(-1);
    expect(fromSh.slice(check)).toContain("-not (Test-Path -LiteralPath (Join-Path $here 'docker-compose.yml') -PathType Leaf)");
    expect(fromSh.slice(check)).toMatch(new RegExp(`^[^\\n]*\\n {2}\\[Console\\]::Error\\.WriteLine\\("${shMessage![1]!.replace(/[.$()]/g, '\\$&')}"\\)\\n {2}exit 1\\n`, 'm'));
    expect(fromSh.indexOf('$here = $PSScriptRoot')).toBeLessThan(check);
    expect(check).toBeLessThan(fromSh.indexOf('docker compose exec'));
  });

  it('runs docker from its own folder and puts the caller\'s folder back after', () => {
    const go = fromSh.indexOf('Set-Location -LiteralPath $here');
    const docker = fromSh.indexOf('docker compose exec');
    expect(fromSh.indexOf('$caller = Get-Location')).toBeLessThan(go);
    expect(go).toBeGreaterThan(-1);
    expect(go).toBeLessThan(docker);
    // The way back is in a finally, so it runs however docker ends.
    expect(fromSh.slice(go)).toMatch(/try \{\n[\s\S]*docker compose exec[\s\S]*\n\} finally \{\n {2}Set-Location -LiteralPath \$caller\.Path\n\}\nexit \$code\n$/);
  });

  it('install.ps1 has -WrapperOnly, which needs -Dir and an install folder, and writes before any download', () => {
    expect(ps1).toContain('[switch]$WrapperOnly');
    const block = ps1.slice(ps1.indexOf('if ($WrapperOnly) {'));
    expect(block).toContain("$PSBoundParameters.ContainsKey('Dir')");
    expect(block).toContain('is not an OpenLDR install folder: it has no .env or no docker-compose.yml.');
    expect(ps1.indexOf('if ($WrapperOnly) {')).toBeLessThan(ps1.indexOf('Fetch "deploy/install/docker-compose.yml"'));
    expect(ps1.indexOf('if ($WrapperOnly) {')).toBeLessThan(ps1.indexOf('if ($Version -eq "auto")'));
  });

  it('install.ps1 writes through a temporary file, stops on a failed write, and -WrapperOnly refuses other options', () => {
    const fn = ps1.slice(ps1.indexOf('function Write-Wrapper {'), ps1.indexOf('if ($WrapperOnly) {'));
    expect(fn).toContain('Set-Content -LiteralPath $temp -Value $wrapper -Encoding utf8 -ErrorAction Stop');
    expect(fn).toContain('Move-Item -LiteralPath $temp -Destination $target -Force -ErrorAction Stop');
    expect(fn).toMatch(/catch \{[\s\S]*Remove-Item -LiteralPath \$temp[\s\S]*exit 1/);
    const block = ps1.slice(ps1.indexOf('if ($WrapperOnly) {'));
    expect(block).toContain("Where-Object { $_ -ne 'Dir' -and $_ -ne 'WrapperOnly' }");
    expect(block).toContain('-WrapperOnly takes no other option than -Dir');
    // Both places write through the function; no direct Set-Content of openldr.ps1 is left.
    expect(ps1).not.toMatch(/Set-Content -Path "\$Dir\/openldr\.ps1"/);
    expect(ps1.match(/^\s*Write-Wrapper$/gm)).toHaveLength(2);
  });
});

/** Source install/lib/resolve-version.sh and call resolve_version with `url`. */
function resolveVersion(url: string): { code: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(
      BASH,
      ['-c', `source "${RESOLVE_VERSION_LIB}"; resolve_version "${url}"`],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    return { code: 0, stdout: stdout.trim(), stderr: '' };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return { code: e.status ?? 1, stdout: (e.stdout ?? '').trim(), stderr: (e.stderr ?? '').trim() };
  }
}

/** Write a latest.json fixture and return a file:// URL curl can fetch with no network. */
function fixture(body: string): string {
  const dir = tempDir('openldr-fixture-');
  const file = join(dir, 'latest.json');
  writeFileSync(file, body);
  return pathToFileURL(file).href;
}

describe('resolve_version', () => {
  it('extracts the version from a well-formed manifest', () => {
    const url = fixture(
      '{\n  "version": "0.2.0",\n  "releasedAt": "2026-08-20",\n  "notesUrl": "https://example.org/x"\n}\n',
    );
    const r = resolveVersion(url);
    expect(r.code).toBe(0);
    expect(r.stdout).toBe('0.2.0');
  });

  it('handles a single-line manifest with no spaces', () => {
    const url = fixture('{"version":"1.10.3","releasedAt":"2026-08-20","notesUrl":"https://example.org/x"}');
    expect(resolveVersion(url).stdout).toBe('1.10.3');
  });

  // The version field is not always first; a naive grep of the first quoted value would take
  // releasedAt.
  it('takes the version field, not whichever field comes first', () => {
    const url = fixture('{"releasedAt":"2026-08-20","version":"0.3.1","notesUrl":"https://example.org/x"}');
    expect(resolveVersion(url).stdout).toBe('0.3.1');
  });

  it('fails when the URL cannot be fetched', () => {
    const r = resolveVersion('file:///definitely/not/here/latest.json');
    expect(r.code).not.toBe(0);
    expect(r.stdout).toBe('');
  });

  it('fails on a manifest with no version field', () => {
    const url = fixture('{"releasedAt":"2026-08-20"}');
    const r = resolveVersion(url);
    expect(r.code).not.toBe(0);
    expect(r.stdout).toBe('');
  });

  // The moving tag must never satisfy the resolve — that is the whole point of the change.
  it('rejects a version that is not X.Y.Z', () => {
    const url = fixture('{"version":"latest","releasedAt":"2026-08-20","notesUrl":"https://example.org/x"}');
    const r = resolveVersion(url);
    expect(r.code).not.toBe(0);
    expect(r.stdout).toBe('');
  });

  it('rejects an empty version', () => {
    const url = fixture('{"version":"","releasedAt":"2026-08-20","notesUrl":"https://example.org/x"}');
    expect(resolveVersion(url).code).not.toBe(0);
  });
});
