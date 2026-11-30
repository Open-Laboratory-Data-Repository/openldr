import { spawn } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { desktopLayout, releaseMarkerPath, type DesktopSystem } from '@openldr/release/desktop-pack';
import { prepareUpdate, type PrepareUpdateInput } from './prepare-update';

// Central management slice 4: what the desktop app, or a launcher on its own, does once its server
// has stopped for an approved update. In order:
//   1. read update/request.json for this version's attempt and the version it updates from;
//   2. download and check the release, unpacked beside the install (prepareUpdate);
//   3. copy the database to update/postgres-<attempt>, after removing earlier copies, when there is
//      room for it (1.2 times its size);
//   4. copy the helper out of the install folder, to update/helper/;
//   5. start the helper, detached. The caller then exits, and the helper swaps the folders.
// Any failure writes update/result.json as failed for this attempt, so the server's boot step fails
// the plan with the reason and the launcher stops asking for the update.

export type UpdateStep = 'download' | 'restart';

export interface RunUpdateDeps {
  prepare(input: PrepareUpdateInput): Promise<{ newRoot: string }>;
  /** Free bytes on the disk that holds `dir`. */
  freeBytes(dir: string): number;
  /** Resolves once the operating system has started it; rejects when it could not (Codex #731). */
  spawnDetached(command: string, args: string[]): Promise<void>;
  now(): Date;
}

export interface RunUpdateInput {
  version: string;
  system: DesktopSystem;
  platform: NodeJS.Platform;
  dataDir: string;
  installRoot: string;
  /** The folder holding update-helper.sh and update-helper.ps1 inside the running install. */
  helperDir: string;
  /** The marker's path inside the install root (installLayout). */
  markerRel: string;
  /** The process the helper waits for: the app or launcher calling this. */
  appPid: number;
  /** What the helper starts: the new version, then the old one on a rollback. */
  start: { command: string; args: string[] };
  /** The launcher's own command, for its `stop`. Null in connect mode. */
  stop: string | null;
  /** Connect mode: no server here, so no database to copy and no launcher to stop. */
  appOnly: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const VERSION = /^\d{1,9}\.\d{1,9}\.\d{1,9}$/;

/** The attempt and the old version of the approved update to `version`, or null. The same file the
 *  server writes (packages/bootstrap/src/update-files.ts); only these three fields are read here. */
export function readUpdateAttempt(dataDir: string, version: string): { attempt: string; from: string } | null {
  try {
    const r = JSON.parse(readFileSync(join(dataDir, 'update', 'request.json'), 'utf8')) as Record<string, unknown>;
    if (r.version !== version || typeof r.attempt !== 'string' || !UUID.test(r.attempt)) return null;
    if (typeof r.from !== 'string' || !VERSION.test(r.from)) return null;
    return { attempt: r.attempt, from: r.from };
  } catch {
    return null;
  }
}

/** Writes update/result.json as failed, the shape the server's boot step reads (update-files.ts). */
export function writeUpdateFailure(dataDir: string, r: { attempt: string; version: string; from: string; error: string; at: string }): void {
  const dir = join(dataDir, 'update');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'result.json');
  const body = { attempt: r.attempt, version: r.version, from: r.from, outcome: 'failed', error: r.error.slice(0, 2000) || 'failed with no message', at: r.at };
  writeFileSync(`${file}.${process.pid}.tmp`, `${JSON.stringify(body, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${file}.${process.pid}.tmp`, file);
}

function dirSize(dir: string): number {
  let total = 0;
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    const s = statSync(p);
    total += s.isDirectory() ? dirSize(p) : s.size;
  }
  return total;
}

const mb = (n: number): string => `${Math.ceil(n / 1024 / 1024)} MB`;

export interface HelperArgs {
  install: string; data: string; waitPid: number; version: string; from: string; attempt: string; markerRel: string;
  start: { command: string; args: string[] }; stop: string | null; pgBackup: string | null; appOnly: boolean;
}

/** The command that runs the helper copied to `helperCopy`: sh on Linux and macOS, PowerShell on
 *  Windows, with the same arguments under each script's own names. */
export function helperCommand(platform: NodeJS.Platform, helperCopy: string, a: HelperArgs): { command: string; args: string[] } {
  if (platform === 'win32') {
    const args = [
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', `${helperCopy}\\update-helper.ps1`,
      '-Install', a.install, '-Data', a.data, '-WaitPid', String(a.waitPid), '-Version', a.version, '-From', a.from,
      '-Attempt', a.attempt, '-MarkerRel', a.markerRel, '-Start', a.start.command,
    ];
    // The start arguments go in a JSON file next to the helper: a PowerShell parameter would split or
    // merge them, and a path in them may hold spaces (Codex #731). runUpdate writes that file.
    if (a.start.args.length > 0) args.push('-StartArgsFile', `${helperCopy}\\start-args.json`);
    if (a.stop) args.push('-Stop', a.stop);
    if (a.pgBackup) args.push('-PgBackup', a.pgBackup);
    if (a.appOnly) args.push('-AppOnly');
    return { command: 'powershell.exe', args };
  }
  const args = [
    join(helperCopy, 'update-helper.sh'), '--install', a.install, '--data', a.data, '--wait-pid', String(a.waitPid),
    '--version', a.version, '--from', a.from, '--attempt', a.attempt, '--marker-rel', a.markerRel, '--start', a.start.command,
  ];
  for (const s of a.start.args) args.push('--start-arg', s);
  if (a.stop) args.push('--stop', a.stop);
  if (a.pgBackup) args.push('--pg-backup', a.pgBackup);
  if (a.appOnly) args.push('--app-only');
  return { command: 'sh', args };
}

/** Where things are in an installed release, from its app folder (Electron's app path, or the folder
 *  two above apps/standalone). Paths follow desktopLayout, so a change to the layout follows here. */
export function installLayout(system: DesktopSystem, appDir: string): { installRoot: string; markerRel: string; binary: string; command: string; helperDir: string } {
  const l = desktopLayout(system);
  const below = l.appDir.split('/').length - 1;
  const installRoot = resolve(appDir, ...Array<string>(below).fill('..'));
  const inside = (p: string): string => p.slice(l.root.length + 1);
  return {
    installRoot,
    markerRel: inside(releaseMarkerPath(system)),
    binary: join(installRoot, ...inside(l.binary).split('/')),
    command: join(installRoot, ...inside(l.command).split('/')),
    helperDir: join(appDir, 'apps', 'desktop', 'update'),
  };
}

/** This machine as a release system, or null when no release is built for it. */
export function currentSystem(platform: NodeJS.Platform = process.platform, arch: string = process.arch): DesktopSystem | null {
  if (platform === 'linux' && arch === 'x64') return 'linux-x64';
  if (platform === 'darwin' && arch === 'arm64') return 'darwin-arm64';
  if (platform === 'win32' && arch === 'x64') return 'win32-x64';
  return null;
}

export async function runUpdate(deps: RunUpdateDeps, input: RunUpdateInput, step: (s: UpdateStep) => void): Promise<void> {
  const req = readUpdateAttempt(input.dataDir, input.version);
  if (!req) throw new Error(`There is no approved update to ${input.version} in this data folder.`);
  try {
    step('download');
    await deps.prepare({ version: input.version, system: input.system, installRoot: input.installRoot, workDir: `${input.installRoot}.download` });

    const updateDir = join(input.dataDir, 'update');
    let pgBackup: string | null = null;
    if (!input.appOnly) {
      // Earlier copies are done with: a success keeps its copy only until the next update.
      for (const n of readdirSync(updateDir)) {
        if (n.startsWith('postgres-')) rmSync(join(updateDir, n), { recursive: true, force: true });
      }
      const pg = join(input.dataDir, 'postgres');
      const need = Math.ceil(dirSize(pg) * 1.2);
      const free = deps.freeBytes(input.dataDir);
      if (free < need) throw new Error(`Not enough free disk space for a copy of the database: it needs ${mb(need)}, and ${mb(free)} is free.`);
      pgBackup = join(updateDir, `postgres-${req.attempt}`);
      cpSync(pg, pgBackup, { recursive: true, verbatimSymlinks: true });
    }

    // The helper runs from the data folder: the install folder is about to move.
    const helperCopy = join(updateDir, 'helper');
    mkdirSync(helperCopy, { recursive: true });
    for (const f of ['update-helper.sh', 'update-helper.ps1']) copyFileSync(join(input.helperDir, f), join(helperCopy, f));
    if (input.platform === 'win32') writeFileSync(join(helperCopy, 'start-args.json'), JSON.stringify(input.start.args));

    step('restart');
    const cmd = helperCommand(input.platform, helperCopy, {
      install: input.installRoot, data: input.dataDir, waitPid: input.appPid, version: input.version, from: req.from,
      attempt: req.attempt, markerRel: input.markerRel, start: input.start, stop: input.appOnly ? null : input.stop,
      pgBackup, appOnly: input.appOnly,
    });
    await deps.spawnDetached(cmd.command, cmd.args);
  } catch (e) {
    writeUpdateFailure(input.dataDir, {
      attempt: req.attempt, version: input.version, from: req.from,
      error: e instanceof Error ? e.message : String(e), at: deps.now().toISOString(),
    });
    throw e;
  }
}

/** Records a failed update for the approved request to `version`, when there is one, so the
 *  server fails the plan and the launcher stops asking for it. */
export function recordUpdateFailure(dataDir: string, version: string, error: string, now = new Date()): void {
  const req = readUpdateAttempt(dataDir, version);
  if (req) writeUpdateFailure(dataDir, { attempt: req.attempt, version, from: req.from, error, at: now.toISOString() });
}

/** runUpdate against this machine. */
export function defaultRunUpdateDeps(): RunUpdateDeps {
  return {
    prepare: prepareUpdate,
    freeBytes: (dir) => {
      const s = statfsSync(dir);
      return Number(s.bavail) * Number(s.bsize);
    },
    spawnDetached: (command, args) => new Promise<void>((done, fail) => {
      const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
      child.once('error', fail);
      child.once('spawn', () => {
        child.unref();
        done();
      });
    }),
    now: () => new Date(),
  };
}
