import { chmodSync, closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { INSTALL_FILES, type ImagesList } from '@openldr/release/images-list';
import { readUpdateRequestFile, readUpdateResult } from '@openldr/bootstrap/update-files';
import { writeHelperResult, type FileOwner } from '@openldr/self-update';

// Central management slice 5: one OpenLDR update on a Docker server, run by the self-update helper.
// Design: docs/superpowers/specs/2026-11-30-central-management-slice-5-docker-update-design.md, and
// the plan's amendments A to G, D2 and D3.
//
// Nothing stops until the release is fetched and checked, the databases fit on disk twice over, and
// every image is pulled by digest. Then the app services stop (never the updater, Postgres or
// Garage), the bundled databases are dumped and checked, the install files and OPENLDR_VERSION are
// swapped, and the services start again. The new api writes started-<attempt> once it listens. With
// no started file within 600 s, everything goes back: files, databases (dropped and restored from
// the dumps), and the old version.
//
// attempt.json in the helper's own volume (updater-state, which the api cannot write) records the
// step reached, after each step. A helper that restarts resumes from it, never from the request or
// the api's files: the api clears request.json once it has settled the plan.

export interface DockerUpdateDeps {
  /** The install folder, mounted at the same path inside the helper as on the host. */
  installDir: string;
  /** The helper's own volume. */
  stateDir: string;
  /** The folder whose update/ the helper shares with the api. */
  dataDir: string;
  /** Where the images come from, as in docker-compose.yml. */
  registry: string;
  /** docker compose, run against the install folder's project. */
  compose(args: string[]): Promise<void>;
  docker(args: string[]): Promise<void>;
  /** A PostgreSQL client tool against the bundled `postgres` service. */
  pg(tool: 'pg_dump' | 'pg_restore' | 'dropdb' | 'createdb', args: string[]): Promise<void>;
  freeBytes(dir: string): number;
  /** The total size in bytes of these databases. */
  dbSizes(dbs: string[]): Promise<number>;
  /** The image id each of these services runs now (Codex #780: the exact images, not tags). */
  serviceImages(services: string[]): Promise<Record<string, string>>;
  /** True when the old api answers its health check. */
  oldApiHealthy(): Promise<boolean>;
  prepare(input: { version: string; running: string; workDir: string }): Promise<{ list: ImagesList; filesDir: string }>;
  /** The api's user, given each file the helper writes in the shared folder. */
  owner?: FileOwner;
  now(): Date;
  sleep(ms: number): Promise<void>;
  log(line: string): void;
  /** Writes a file's or a folder's contents through to the disk. The default is fsync; tests record
   *  the order instead. */
  flush?(path: string): void;
}

export type DockerUpdateOutcome = 'none' | 'applied' | 'rolled_back' | 'failed';

type Step =
  | 'prepared' | 'stopping' | 'stopped' | 'dumped' | 'files-written' | 'started-new'
  | 'rb-stopped' | 'rb-files-restored' | 'rb-db-restored' | 'rb-result-written' | 'rb-started-old' | 'done';

interface Attempt { attempt: string; version: string; from: string; revision: number; step: Step; startedNewAt?: string; why?: string; updaterDigest?: string }

const APP_SERVICES = ['api', 'studio', 'web', 'gateway'];
const WAIT_MS = 600_000;
const POLL_MS = 5_000;
const KEEP_FINISHED = 50;
const VERSION = /^\d{1,9}\.\d{1,9}\.\d{1,9}$/;
const IMAGE_ID = /^sha256:[0-9a-f]{64}$/;

// ---- the install's .env ------------------------------------------------------------------------

const envPath = (d: DockerUpdateDeps) => join(d.installDir, '.env');
const readEnv = (d: DockerUpdateDeps) => readFileSync(envPath(d), 'utf8');

function envValue(text: string, key: string): string | null {
  for (const line of text.split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.replace(/\r$/, ''));
    if (m && m[1] === key) return m[2]!.replace(/^"(.*)"$/, '$1');
  }
  return null;
}

/** The .env text with KEY set to value, every other line kept. */
function withLine(text: string, key: string, value: string): string {
  const lines = text.split('\n');
  const i = lines.findIndex((l) => l.startsWith(`${key}=`));
  if (i >= 0) lines[i] = `${key}=${value}`;
  else lines.splice(lines.length && lines.at(-1) === '' ? lines.length - 1 : lines.length, 0, `${key}=${value}`);
  return lines.join('\n');
}

const withVersion = (text: string, version: string) => withLine(text, 'OPENLDR_VERSION', version);

/** The app services this install runs: Keycloak too when its profile is on. Never the updater. */
function services(env: string): string[] {
  const profiles = (envValue(env, 'COMPOSE_PROFILES') ?? '').split(',').map((p) => p.trim());
  return profiles.includes('keycloak') ? [...APP_SERVICES, 'keycloak'] : APP_SERVICES;
}

const WAREHOUSE_ELSEWHERE = "The warehouse database is not on this server's own Postgres, so OpenLDR cannot update itself. Update it by hand, as the upgrading guide says.";

/** The databases the helper dumps. Throws when one is not on the bundled `postgres` service. */
function databases(env: string): string[] {
  const dbs: string[] = [];
  // The installer writes TARGET_STORE_ADAPTER=mysql or mssql with no TARGET_DATABASE_URL: a warehouse
  // the helper could not put back (Codex #780). Only pg, and both URLs, are accepted.
  const adapter = envValue(env, 'TARGET_STORE_ADAPTER') ?? 'pg';
  if (adapter !== 'pg') throw new Error(WAREHOUSE_ELSEWHERE);
  for (const key of ['INTERNAL_DATABASE_URL', 'TARGET_DATABASE_URL']) {
    const raw = envValue(env, key);
    if (!raw) throw new Error(WAREHOUSE_ELSEWHERE);
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new Error(WAREHOUSE_ELSEWHERE);
    }
    if (!/^postgres(ql)?:$/.test(url.protocol) || url.hostname !== 'postgres') throw new Error(WAREHOUSE_ELSEWHERE);
    const name = decodeURIComponent(url.pathname.replace(/^\//, ''));
    if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error(WAREHOUSE_ELSEWHERE);
    dbs.push(name);
  }
  if (services(env).includes('keycloak')) dbs.push('keycloak');
  return dbs;
}

// ---- the helper's own state --------------------------------------------------------------------

const attemptPath = (d: DockerUpdateDeps) => join(d.stateDir, 'attempt.json');
const handOffPath = (stateDir: string) => join(stateDir, 'handoff.json');

/** The helper image to hand over to, written only when an update applied (Codex #788): its version
 *  and the digest IMAGES verified. Null when there is none, or once this helper is that version (the
 *  hand-off is done, and the record goes). Never from .env alone. */
export function pendingHandOff(stateDir: string, ownVersion: string): { version: string; digest: string } | null {
  let h: { version?: unknown; digest?: unknown };
  try {
    h = JSON.parse(readFileSync(handOffPath(stateDir), 'utf8')) as typeof h;
  } catch {
    return null;
  }
  if (typeof h.version !== 'string' || !VERSION.test(h.version) || typeof h.digest !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(h.digest)) return null;
  if (h.version === ownVersion) {
    rmSync(handOffPath(stateDir), { force: true });
    return null;
  }
  return { version: h.version, digest: h.digest };
}
const finishedPath = (d: DockerUpdateDeps) => join(d.stateDir, 'finished.json');
const backupDir = (d: DockerUpdateDeps, attempt: string) => join(d.stateDir, `backup-${attempt}`);

/** fsync on a file or a folder. Without it a power cut can undo a write that already returned: an
 *  install file overwritten in place came back empty while the checkpoint said the files were
 *  written, on the 0.1.19 rerun (X2). */
export function fsyncPath(path: string): void {
  const fd = openSync(path, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

const flush = (d: DockerUpdateDeps, path: string) => (d.flush ?? fsyncPath)(path);

/** Flushes each file, then each folder that holds one, so the bytes and the names both survive. */
function flushAll(d: DockerUpdateDeps, files: string[]): void {
  for (const f of files) flush(d, f);
  for (const dir of new Set(files.map((f) => dirname(f)))) flush(d, dir);
}

/** Written to a temporary name, flushed, then renamed and the folder flushed, so after a power cut
 *  the file holds either the old value or the new one, never nothing. */
function writeJson(path: string, value: unknown): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value)}\n`);
  fsyncPath(tmp);
  renameSync(tmp, path);
  fsyncPath(dirname(path));
}

function readCheckpoint(d: DockerUpdateDeps): Attempt | null {
  try {
    const a = JSON.parse(readFileSync(attemptPath(d), 'utf8')) as Attempt;
    return typeof a.attempt === 'string' && typeof a.step === 'string' ? a : null;
  } catch {
    return null;
  }
}

function save(d: DockerUpdateDeps, a: Attempt, step: Step, extra: Partial<Attempt> = {}): Attempt {
  const next = { ...a, ...extra, step };
  writeJson(attemptPath(d), next);
  d.log(`update ${a.attempt}: ${step}`);
  return next;
}

function readFinished(d: DockerUpdateDeps): string[] {
  try {
    const v = JSON.parse(readFileSync(finishedPath(d), 'utf8')) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function finish(d: DockerUpdateDeps, a: Attempt): void {
  save(d, a, 'done');
  writeJson(finishedPath(d), [...readFinished(d).filter((x) => x !== a.attempt), a.attempt].slice(-KEEP_FINISHED));
}

const started = (d: DockerUpdateDeps, attempt: string) => existsSync(join(d.dataDir, 'update', `started-${attempt}`));

function result(d: DockerUpdateDeps, a: Attempt, outcome: 'failed' | 'rolled_back', error: string): void {
  writeHelperResult(d.dataDir, { attempt: a.attempt, version: a.version, from: a.from, outcome, error, at: d.now().toISOString() }, d.owner);
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---- install files -----------------------------------------------------------------------------

/** Copies the install files and .env as they are now into the attempt's backup, notes which files
 *  were not there, and records the image each service runs. */
function saveOldState(d: DockerUpdateDeps, attempt: string, images: Record<string, string>): void {
  const old = join(backupDir(d, attempt), 'old');
  mkdirSync(old, { recursive: true });
  const absent: string[] = [];
  const copied: string[] = [];
  for (const f of INSTALL_FILES) {
    const from = join(d.installDir, f.installed);
    if (existsSync(from)) {
      copyFileSync(from, join(old, f.asset));
      copied.push(join(old, f.asset));
    } else absent.push(f.asset);
  }
  copyFileSync(envPath(d), join(old, '.env'));
  copied.push(join(old, '.env'));
  writeJson(join(old, 'absent.json'), absent);
  writeJson(join(old, 'images.json'), images);
  // The backup is on the disk before any install file is overwritten.
  flushAll(d, copied);
}

function readOldJson<T>(d: DockerUpdateDeps, attempt: string, name: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(join(backupDir(d, attempt), 'old', name), 'utf8')) as T;
  } catch {
    return fallback;
  }
}

/** Tags the exact images that ran before as the old version again, so `up` starts those and not
 *  whatever a moving tag now names (Codex #780). Safe to repeat. */
async function restoreOldImages(d: DockerUpdateDeps, a: Attempt): Promise<void> {
  // Fails closed: a missing or damaged record, or a service without its id, is an error, never a
  // skipped tag that would let `up` start whatever the tag names now (Codex #782).
  let images: Record<string, unknown>;
  try {
    images = JSON.parse(readFileSync(join(backupDir(d, a.attempt), 'old', 'images.json'), 'utf8')) as Record<string, unknown>;
  } catch (e) {
    throw new Error(`the record of the images ${a.from} ran could not be read (${message(e)})`);
  }
  for (const service of services(readEnv(d))) {
    const id = images[service];
    if (typeof id !== 'string' || !IMAGE_ID.test(id)) throw new Error(`the record has no image for the ${service} service`);
    await d.docker(['tag', id, `${d.registry}/openldr-${service}:${a.from}`]);
  }
}

/** The result when the old version cannot be started as it was: everything stays stopped. */
function leftStopped(d: DockerUpdateDeps, a: Attempt, why: string): DockerUpdateOutcome {
  result(d, a, 'failed', `OpenLDR ${a.version} was not kept, and ${why}, so OpenLDR was left stopped. Restore the backup in updater-state by hand before you start ${a.from}.`);
  finish(d, a);
  return 'failed';
}

/** Puts the saved install files and .env back. The same bytes each time, so it can run again. */
function restoreOldFiles(d: DockerUpdateDeps, attempt: string): void {
  const old = join(backupDir(d, attempt), 'old');
  const written: string[] = [];
  for (const f of INSTALL_FILES) {
    const from = join(old, f.asset);
    if (!existsSync(from)) continue;
    const to = join(d.installDir, f.installed);
    copyFileSync(from, to);
    chmodSync(to, f.mode);
    written.push(to);
  }
  if (existsSync(join(old, '.env'))) {
    copyFileSync(join(old, '.env'), envPath(d));
    written.push(envPath(d));
  }
  // A file the old install did not have goes again, such as the Keycloak realm on a local sign-in
  // install (Codex #780).
  for (const asset of readOldJson<string[]>(d, attempt, 'absent.json', [])) {
    const f = INSTALL_FILES.find((x) => x.asset === asset);
    if (f) rmSync(join(d.installDir, f.installed), { force: true });
  }
  flushAll(d, written);
  // The folders a removed file was in, so the removal holds too.
  for (const dir of new Set(INSTALL_FILES.map((f) => dirname(join(d.installDir, f.installed))))) {
    if (existsSync(dir)) flush(d, dir);
  }
}

/** Overwrites the install files in place, so each keeps its owner on the host, then flushes them.
 *  The caller records `files-written` only after this returns. */
function writeNewFiles(d: DockerUpdateDeps, filesDir: string, version: string, updaterDigest?: string): void {
  const written: string[] = [];
  for (const f of INSTALL_FILES) {
    const to = join(d.installDir, f.installed);
    mkdirSync(join(to, '..'), { recursive: true });
    copyFileSync(join(filesDir, f.asset), to);
    chmodSync(to, f.mode);
    written.push(to);
  }
  let env = withVersion(readEnv(d), version);
  // The helper's own image, pinned to the digest IMAGES verified (Codex #790). A rollback puts the
  // old .env back, and with it the old pin.
  if (updaterDigest) env = withLine(env, 'OPENLDR_UPDATER_IMAGE', `${d.registry}/openldr-updater@${updaterDigest}`);
  writeFileSync(envPath(d), env);
  written.push(envPath(d));
  flushAll(d, written);
}

// ---- the update --------------------------------------------------------------------------------

/** Runs the update request.json asks for, or goes on with one a restart interrupted. */
export async function runDockerUpdate(d: DockerUpdateDeps): Promise<DockerUpdateOutcome> {
  const active = readCheckpoint(d);
  // An attempt under way is finished first; a new request waits for it (Codex #759).
  if (active && active.step !== 'done') return resumeDockerUpdate(d);

  const file = readUpdateRequestFile(d.dataDir);
  if (file.kind !== 'ok') return 'none';
  const req = file.req;
  if (readFinished(d).includes(req.attempt)) return 'none';
  const existing = readUpdateResult(d.dataDir);
  if (existing && existing.attempt === req.attempt) return 'none';

  // `from` is the version the api wrote, which the api's reader accepts in a result (Codex #780).
  const a: Attempt = { attempt: req.attempt, version: req.version, from: req.from, revision: req.revision, step: 'prepared' };
  const refuse = (why: string): DockerUpdateOutcome => {
    // The result first: a cleanup that fails must not hide the refusal (Codex #782).
    result(d, a, 'failed', why);
    finish(d, a);
    try {
      rmSync(join(d.stateDir, 'download'), { recursive: true, force: true });
    } catch (e) {
      d.log(`update ${a.attempt}: could not remove the download: ${message(e)}`);
    }
    return 'failed';
  };
  let env: string;
  try {
    env = readEnv(d);
  } catch (e) {
    return refuse(`This server's .env could not be read, so the update was not run: ${message(e)}`);
  }
  const running = envValue(env, 'OPENLDR_VERSION');
  // A request present with no checkpoint is new: .env must still name the version it was asked from,
  // even when .env already names the target (Codex #784). The api clears a settled request, so a
  // finished update never reaches here.
  if (!running || !VERSION.test(running)) {
    return refuse(`This server runs the image tag "${(running ?? '').slice(0, 40)}", not a version, so it cannot update itself. Pin a version in .env as the upgrading guide says, then approve again.`);
  }
  if (running !== req.from) {
    return refuse(`This server runs OpenLDR ${running}, but the update was asked from ${req.from}, so it was not run. Approve the plan again.`);
  }

  // Before anything stops. Any error here is a failed result, and nothing has stopped (Codex #780).
  const svc = services(env);
  let prepared: { list: ImagesList; filesDir: string };
  try {
    const dbs = databases(env);
    prepared = await d.prepare({ version: req.version, running, workDir: join(d.stateDir, 'download') });
    const need = Math.ceil((await d.dbSizes(dbs)) * 1.2);
    const free = d.freeBytes(d.stateDir);
    if (free < need) {
      const mb = (n: number) => `${Math.ceil(n / 1024 / 1024)} MB`;
      throw new Error(`Not enough free disk space for a copy of the databases: ${mb(need)} needed, ${mb(free)} free.`);
    }
    for (const image of prepared.list.images) {
      const byDigest = `${d.registry}/${image.name}@${image.digest}`;
      await d.docker(['pull', byDigest]);
      await d.docker(['tag', byDigest, `${d.registry}/${image.name}:${req.version}`]);
    }
    // Every service needs its real image id before anything stops (Codex #782).
    const images = await d.serviceImages(svc);
    for (const service of svc) {
      if (!IMAGE_ID.test(images[service] ?? '')) throw new Error(`No image id was found for the ${service} service, so the update was not run.`);
    }
    saveOldState(d, a.attempt, images);
    // The updater image this release ships, as verified in IMAGES: the only one the helper will hand
    // over to after the update applied (Codex #788).
    a.updaterDigest = prepared.list.images.find((i) => i.name === 'openldr-updater')?.digest;
  } catch (e) {
    return refuse(message(e));
  }

  let at = save(d, a, 'prepared');
  at = save(d, at, 'stopping');
  await d.compose(['stop', ...svc]);
  at = save(d, at, 'stopped');

  const dbDir = join(backupDir(d, at.attempt), 'db');
  mkdirSync(dbDir, { recursive: true });
  try {
    const dbs = databases(env);
    for (const db of dbs) await d.pg('pg_dump', ['-Fc', '-f', join(dbDir, `${db}.dump`), db]);
    for (const db of dbs) await d.pg('pg_restore', ['--list', join(dbDir, `${db}.dump`)]);
    // pg_dump syncs its own file; this makes sure, and keeps the names in the folder too.
    flushAll(d, dbs.map((db) => join(dbDir, `${db}.dump`)));
  } catch (e) {
    // Nothing was swapped yet: the old version starts again. Older backups stay (Codex #755 E).
    restoreOldFiles(d, at.attempt);
    try {
      await restoreOldImages(d, at);
    } catch (imgErr) {
      return leftStopped(d, at, message(imgErr));
    }
    await d.compose(['up', '-d', '--pull', 'never', ...svc]);
    result(d, at, 'failed', `A copy of the databases could not be made, so the update was not run: ${message(e)} OpenLDR ${at.from} was started again.`);
    finish(d, at);
    return 'failed';
  }
  at = save(d, at, 'dumped');
  // Only now, with this dump checked, do older backups go.
  for (const n of readdirSync(d.stateDir)) {
    if (n.startsWith('backup-') && n !== `backup-${at.attempt}`) rmSync(join(d.stateDir, n), { recursive: true, force: true });
  }

  writeNewFiles(d, prepared.filesDir, at.version, at.updaterDigest);
  rmSync(join(d.stateDir, 'download'), { recursive: true, force: true });
  at = save(d, at, 'files-written');
  return startNewAndWait(d, at);
}

async function startNewAndWait(d: DockerUpdateDeps, a: Attempt): Promise<DockerUpdateOutcome> {
  try {
    await d.compose(['up', '-d', '--pull', 'never', ...services(readEnv(d))]);
  } catch (e) {
    // A start that fails at once goes straight to the rollback, never round again (Codex #780).
    return rollBack(d, a, 'rb-stopped', `OpenLDR ${a.version} could not be started (${message(e)}), so ${a.from} was put back.`);
  }
  const at = save(d, a, 'started-new', { startedNewAt: d.now().toISOString() });
  return waitForStart(d, at);
}

async function waitForStart(d: DockerUpdateDeps, a: Attempt): Promise<DockerUpdateOutcome> {
  const deadline = Date.parse(a.startedNewAt ?? d.now().toISOString()) + WAIT_MS;
  for (;;) {
    if (started(d, a.attempt)) {
      if (a.updaterDigest) writeJson(handOffPath(d.stateDir), { version: a.version, digest: a.updaterDigest });
      finish(d, a);
      return 'applied';
    }
    const left = deadline - d.now().getTime();
    if (left <= 0) return rollBack(d, a, 'rb-stopped');
    await d.sleep(Math.min(POLL_MS, left));
  }
}

/** Rolls back from `from`, the first rollback step not yet done. */
async function rollBack(d: DockerUpdateDeps, a: Attempt, from: Step, why?: string): Promise<DockerUpdateOutcome> {
  const order: Step[] = ['rb-stopped', 'rb-files-restored', 'rb-db-restored', 'rb-result-written', 'rb-started-old'];
  // The reason travels in the checkpoint, so a resumed rollback reports the same one.
  let at: Attempt = why ? { ...a, why } : a;
  const todo = (s: Step) => order.indexOf(s) >= order.indexOf(from);
  if (todo('rb-stopped')) {
    await d.compose(['stop', ...services(readEnv(d))]);
    at = save(d, at, 'rb-stopped');
  }
  if (todo('rb-files-restored')) {
    restoreOldFiles(d, at.attempt);
    try {
      await restoreOldImages(d, at);
    } catch (e) {
      return leftStopped(d, at, message(e));
    }
    at = save(d, at, 'rb-files-restored');
  }
  if (todo('rb-db-restored')) {
    const dbDir = join(backupDir(d, at.attempt), 'db');
    for (const db of databases(readEnv(d))) {
      try {
        // Into a clean database: pg_restore --clean would leave tables a new migration added.
        await d.pg('dropdb', ['--if-exists', '--force', db]);
        await d.pg('createdb', [db]);
        await d.pg('pg_restore', ['--exit-on-error', '-d', db, join(dbDir, `${db}.dump`)]);
      } catch (e) {
        result(d, at, 'failed', `OpenLDR ${at.version} did not start, and the database ${db} could not be put back (${message(e)}), so OpenLDR was left stopped. Restore the backup in updater-state by hand before you start ${at.from}.`);
        finish(d, at);
        return 'failed';
      }
    }
    at = save(d, at, 'rb-db-restored');
  }
  if (todo('rb-result-written')) {
    result(d, at, 'rolled_back', at.why ?? `OpenLDR ${at.version} did not start within ${WAIT_MS / 1000} seconds, so ${at.from} was put back.`);
    at = save(d, at, 'rb-result-written');
  }
  if (todo('rb-started-old')) {
    // On a resume from here the old api may already be up and have settled the result (Codex #759):
    // then it is left alone. In a rollback just made it is stopped, so it always starts.
    const resumedHere = from === 'rb-started-old';
    if (!resumedHere || !(await d.oldApiHealthy())) await d.compose(['up', '-d', '--pull', 'never', ...services(readEnv(d))]);
    at = save(d, at, 'rb-started-old');
  }
  finish(d, at);
  return 'rolled_back';
}

/** Goes on with an attempt a restart interrupted, from its checkpoint (Codex #757, #759). */
export async function resumeDockerUpdate(d: DockerUpdateDeps): Promise<DockerUpdateOutcome> {
  const a = readCheckpoint(d);
  if (!a || a.step === 'done') return 'none';
  d.log(`update ${a.attempt}: resuming at ${a.step}`);
  switch (a.step) {
    case 'prepared':
    case 'stopping':
    case 'stopped':
    case 'dumped':
      restoreOldFiles(d, a.attempt);
      try {
        await restoreOldImages(d, a);
      } catch (e) {
        return leftStopped(d, a, message(e));
      }
      await d.compose(['up', '-d', '--pull', 'never', ...services(readEnv(d))]);
      result(d, a, 'failed', `The update was interrupted before OpenLDR ${a.version} started. OpenLDR ${a.from} was started again.`);
      finish(d, a);
      return 'failed';
    case 'files-written':
      // The new services may never have been started: start them now and wait from now.
      return startNewAndWait(d, a);
    case 'started-new':
      return waitForStart(d, a);
    case 'rb-stopped':
      return rollBack(d, a, 'rb-files-restored');
    case 'rb-files-restored':
      return rollBack(d, a, 'rb-db-restored');
    case 'rb-db-restored':
      return rollBack(d, a, 'rb-result-written');
    case 'rb-result-written':
      return rollBack(d, a, 'rb-started-old');
    case 'rb-started-old':
      finish(d, a);
      return 'rolled_back';
    default:
      return 'none';
  }
}
