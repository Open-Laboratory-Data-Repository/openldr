// openldr backup (design docs/superpowers/specs/2026-12-11-openldr-backup-design.md).
//
// One service for the routes, the CLI and the nightly schedule. It runs inside the api, as the api's
// user, and writes one dated folder per run into the api's own `backups` volume. COMPLETE is written
// last: a folder without it is a failed run, never listed as good, never exported, never restored.
import { chmod, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createReadStream, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { Readable } from 'node:stream';
import { pack } from 'tar-stream';
import type { AppSettingStore } from '@openldr/db';
import type { Config } from '@openldr/config';
import type { Logger } from '@openldr/core';
import type { AuditActor, AuditDetails } from './record-audit';

export interface BackupSchedule { enabled: boolean; time: string; keepDays: number }

export interface BackupEntry {
  name: string;
  startedAt: string;
  sizeBytes: number;
  complete: boolean;
  /** True while this api process is still writing it. */
  running: boolean;
  startedBy: string;
  error: string | null;
  databases: string[];
  objects: number;
}

export interface BackupService {
  run(actor: AuditActor): Promise<BackupEntry>;
  /** Starts a run and answers once its folder exists; the run goes on by itself. Studio uses it, so the
   *  request never waits on the gateway's read timeout. */
  start(actor: AuditActor): Promise<{ name: string }>;
  list(): Promise<BackupEntry[]>;
  /** When the newest backup started, from its folder name alone. The nightly check runs every minute
   *  and must not stat every stored file to learn it. */
  lastStartedAt(): Promise<Date | null>;
  getSchedule(): Promise<BackupSchedule>;
  setSchedule(s: BackupSchedule, actor: AuditActor): Promise<BackupSchedule>;
  open(name: string, actor: AuditActor): Promise<Readable>;
}

/** What a backup reads from the install. backup-io.ts holds the real one. */
export interface BackupIo {
  listDatabases(): Promise<string[]>;
  dumpGlobals(to: string): Promise<void>;
  dumpDatabase(name: string, to: string): Promise<void>;
  copyBucket(toDir: string): AsyncIterable<{ key: string; size: number; sha256: string }>;
  readMountedEnv(): Promise<string>;
  copyTrust(toDir: string): Promise<void>;
  version(): string;
}

export class BackupBusyError extends Error {
  constructor() { super('a backup is already running'); this.name = 'BackupBusyError'; }
}
export class BackupRefusedError extends Error {
  constructor(msg: string) { super(msg); this.name = 'BackupRefusedError'; }
}
export class BackupRuleError extends Error {
  constructor(msg: string) { super(msg); this.name = 'BackupRuleError'; }
}
export class BackupNotFoundError extends Error {
  constructor(name: string) { super(`no complete backup named ${name}`); this.name = 'BackupNotFoundError'; }
}
export class BackupUnavailableError extends Error {
  constructor() { super("backups need a server install with this release's docker-compose.yml"); this.name = 'BackupUnavailableError'; }
}

/** Where the api image mounts the `backups` volume. */
export const BACKUP_ROOT = '/var/lib/openldr-backups';
/** Where the compose file mounts the install's .env, read-only. Same value as backup-io's MOUNTED_ENV. */
const INSTALL_ENV = '/etc/openldr/install.env';

/** Backups run only where the compose file gives the api both the volume and the .env. The image makes
 *  the backups folder itself, so an install still on an older docker-compose.yml has the folder but no
 *  .env: there, every run would fail and write into the container layer. */
export function backupsAvailable(exists: (p: string) => boolean = existsSync): boolean {
  return exists(BACKUP_ROOT) && exists(INSTALL_ENV);
}
export const BACKUP_SCHEDULE_KEY = 'backup.schedule';
export const DEFAULT_BACKUP_SCHEDULE: BackupSchedule = { enabled: false, time: '02:00', keepDays: 14 };
/** A backup folder's name: its start time in UTC. */
export const BACKUP_NAME = /^\d{4}-\d{2}-\d{2}-\d{6}$/;
const KNOWN_DATABASES = ['openldr', 'openldr_target', 'keycloak'];
const REQUIRED_DATABASES = ['openldr', 'openldr_target'];
const STALE_ENV = 'the mounted .env does not match the running install; restart OpenLDR and try again';
const OTHER_WAREHOUSE = 'backups cover the bundled PostgreSQL only; back up this warehouse with its own tools';

export interface BackupServiceDeps {
  root: string;
  io: BackupIo;
  settings: AppSettingStore;
  audit: (actor: AuditActor, d: AuditDetails) => Promise<void>;
  /** Runs fn holding the backup lock; throws BackupBusyError when another run holds it. `stillHeld`
   *  turns false when the lock's connection drops; Postgres has then freed the lock. */
  lock: <T>(fn: (stillHeld: () => boolean) => Promise<T>) => Promise<T>;
  /** Whether any process holds the backup lock now. The CLI runs in its own process, so it cannot see
   *  this process's run in memory; without this its list would call a running backup stopped. */
  lockHeld?: () => Promise<boolean>;
  /** SECRETS_ENCRYPTION_KEY of the running process. */
  runningKey: string | undefined;
  cfg: Pick<Config, 'TARGET_STORE_ADAPTER' | 'TARGET_DATABASE_URL' | 'INTERNAL_DATABASE_URL'>;
  now?: () => Date;
  logger: Logger;
}

/** The folder name for a start time: YYYY-MM-DD-HHMMSS in UTC. */
export function backupName(at: Date): string {
  const iso = at.toISOString();
  return `${iso.slice(0, 10)}-${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}`;
}

function nameTime(name: string): number {
  return Date.UTC(+name.slice(0, 4), +name.slice(5, 7) - 1, +name.slice(8, 10), +name.slice(11, 13), +name.slice(13, 15), +name.slice(15, 17));
}

/**
 * Whether the installer starts Keycloak for this .env: its first AUTH_ADAPTER value, as written, is
 * not local. No line means keycloak, the server's default. This reads it exactly as install.sh env_auth
 * does (only the carriage return dropped, no trimming), so a backup this calls complete is one that
 * install.sh will restore. install.ps1 trims, so it accepts at least as much.
 */
export function startsKeycloak(text: string): boolean {
  const m = /^AUTH_ADAPTER=(.*)$/m.exec(text.replace(/\r/g, ''));
  const auth = m ? m[1] : '';
  return (auth || 'keycloak') !== 'local';
}

/** KEY=VALUE lines of a .env file, with surrounding quotes removed. */
export function parseEnvText(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    let v = line.slice(eq + 1).trim();
    if (v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) v = v.slice(1, -1);
    out[line.slice(0, eq).trim()] = v;
  }
  return out;
}

function hostPort(url: string | undefined): string | null {
  if (!url) return null;
  try { const u = new URL(url); return `${u.hostname}:${u.port || '5432'}`; } catch { return null; }
}

function databaseName(url: string | undefined): string | null {
  if (!url) return null;
  try { return decodeURIComponent(new URL(url).pathname.replace(/^\//, '')) || null; } catch { return null; }
}

/** Every file and folder under dir, folders before what they hold. */
async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(p, ...(await walk(p)));
    else out.push(p);
  }
  return out;
}

async function exists(p: string): Promise<boolean> {
  try { await stat(p); return true; } catch { return false; }
}

export function checkBackupSchedule(s: BackupSchedule): void {
  if (typeof s?.enabled !== 'boolean') throw new BackupRuleError('enabled must be true or false');
  if (typeof s.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time)) throw new BackupRuleError('time must be HH:MM, from 00:00 to 23:59');
  if (!Number.isInteger(s.keepDays) || s.keepDays < 1 || s.keepDays > 365) throw new BackupRuleError('keep days must be a whole number from 1 to 365');
}

export function createBackupService(deps: BackupServiceDeps): BackupService {
  const now = deps.now ?? (() => new Date());
  const { root, io } = deps;

  async function getSchedule(): Promise<BackupSchedule> {
    const row = await deps.settings.get(BACKUP_SCHEDULE_KEY);
    if (!row) return { ...DEFAULT_BACKUP_SCHEDULE };
    try {
      const s = JSON.parse(row.value) as BackupSchedule;
      checkBackupSchedule(s);
      return { enabled: s.enabled, time: s.time, keepDays: s.keepDays };
    } catch {
      deps.logger.warn({ key: BACKUP_SCHEDULE_KEY }, 'backup schedule setting is not readable; using the default');
      return { ...DEFAULT_BACKUP_SCHEDULE };
    }
  }

  /** The run this process is writing now, if any. */
  let current: string | null = null;

  async function entryOf(name: string, heldElsewhere = false): Promise<BackupEntry> {
    const dir = join(root, name);
    let rec: Partial<BackupEntry>;
    try { rec = JSON.parse(await readFile(join(dir, 'run.json'), 'utf8')) as Partial<BackupEntry>; } catch { rec = { error: 'no run record' }; }
    let size = 0;
    for (const p of await walk(dir)) { const st = await stat(p); if (st.isFile()) size += st.size; }
    const complete = await exists(join(dir, 'COMPLETE'));
    const running = name === current || (heldElsewhere && !complete && rec.error == null);
    return {
      name,
      startedAt: rec.startedAt ?? new Date(nameTime(name)).toISOString(),
      sizeBytes: size,
      complete,
      running,
      startedBy: rec.startedBy ?? '',
      // No COMPLETE, no recorded error and nobody writing it: a restart or a kill stopped that run.
      error: rec.error ?? (complete || running ? null : 'stopped before it finished'),
      databases: rec.databases ?? [],
      objects: rec.objects ?? 0,
    };
  }

  async function names(): Promise<string[]> {
    if (!(await exists(root))) return [];
    const out: string[] = [];
    for (const e of await readdir(root, { withFileTypes: true })) if (e.isDirectory() && BACKUP_NAME.test(e.name)) out.push(e.name);
    return out.sort();
  }

  /** Removes dated folders older than keepDays, except the newest complete backup, which always stays.
   *  Runs before each run, so a disk the old backups filled is freed first, and again after a
   *  complete one. */
  /** Removes backups older than keepDays. `stillHeld` is checked before each removal: a run that lost
   *  its lock must not delete folders another run may now own (Codex review B4). */
  async function prune(keepDays: number, stillHeld: () => boolean = () => true): Promise<void> {
    const cutoff = now().getTime() - keepDays * 86_400_000;
    const all = await names();
    let keep: string | null = null;
    for (const n of [...all].reverse()) if (await exists(join(root, n, 'COMPLETE'))) { keep = n; break; }
    for (const n of all) {
      if (n === keep || n === current || nameTime(n) >= cutoff) continue;
      if (!stillHeld()) return;
      await rm(join(root, n), { recursive: true, force: true });
      deps.logger.info({ backup: n }, 'backup: removed, older than the keep days');
    }
  }

  function refuseOtherWarehouse(): void {
    if (deps.cfg.TARGET_STORE_ADAPTER !== 'pg') throw new BackupRefusedError(OTHER_WAREHOUSE);
    const t = hostPort(deps.cfg.TARGET_DATABASE_URL);
    if (t !== null && t !== hostPort(deps.cfg.INTERNAL_DATABASE_URL)) throw new BackupRefusedError(OTHER_WAREHOUSE);
    // On the bundled server only the installer's openldr_target is backed up, so another name would
    // be left out of a backup that says complete.
    const name = databaseName(deps.cfg.TARGET_DATABASE_URL);
    if (name !== null && name !== 'openldr_target') throw new BackupRefusedError(OTHER_WAREHOUSE);
  }

  async function run(actor: AuditActor, onStarted?: (name: string) => void): Promise<BackupEntry> {
    refuseOtherWarehouse();
    return deps.lock(async (stillHeld) => {
      const started = now();
      const name = backupName(started);
      const dir = join(root, name);
      await mkdir(root, { recursive: true });
      await prune((await getSchedule()).keepDays, stillHeld).catch((err: unknown) => {
        deps.logger.warn({ err }, 'backup: could not remove old backups before the run');
      });
      await mkdir(dir, { mode: 0o700 });
      current = name;
      try {
        return await writeRun(actor, name, dir, started, stillHeld, onStarted);
      } finally {
        current = null;
      }
    });
  }

  async function writeRun(actor: AuditActor, name: string, dir: string, started: Date, stillHeld: () => boolean, onStarted?: (name: string) => void): Promise<BackupEntry> {
    // As the sync drain (Codex review S2b): once the lock is lost another run may start, so stop
    // before the next long step. A step already running still finishes.
    const checkLock = () => { if (!stillHeld()) throw new Error(LOST_LOCK); };
    {
      const rec = {
        startedAt: started.toISOString(), startedBy: actor.actorName ?? actor.actorId ?? '',
        error: null as string | null, databases: [] as string[], objects: 0,
      };
      const writeRec = () => writeFile(join(dir, 'run.json'), JSON.stringify(rec, null, 2) + '\n', { mode: 0o600 });
      await writeRec();
      onStarted?.(name);
      try {
        const envText = await io.readMountedEnv();
        const env = parseEnvText(envText);
        if (!deps.runningKey || env.SECRETS_ENCRYPTION_KEY !== deps.runningKey) throw new Error(STALE_ENV);
        const required = [...REQUIRED_DATABASES];
        if (startsKeycloak(envText) || (env.COMPOSE_PROFILES ?? '').split(',').map((p) => p.trim()).includes('keycloak')) required.push('keycloak');
        const present = await io.listDatabases();
        for (const db of required) if (!present.includes(db)) throw new Error(`the ${db} database is missing`);
        const dbs = present.filter((d) => KNOWN_DATABASES.includes(d)).sort();

        checkLock();
        await io.dumpGlobals(join(dir, 'globals.sql'));
        for (const db of dbs) { checkLock(); await io.dumpDatabase(db, join(dir, `${db}.dump`)); }
        await writeFile(join(dir, 'databases.txt'), dbs.map((d) => `${d}\n`).join(''));
        rec.databases = dbs;

        await mkdir(join(dir, 'install', 'config'), { recursive: true });
        await writeFile(join(dir, 'install', '.env'), envText);
        await io.copyTrust(join(dir, 'install', 'config', 'trust'));

        checkLock();
        const storage = join(dir, 'storage');
        await mkdir(storage, { recursive: true });
        const lines: string[] = [];
        for await (const o of io.copyBucket(storage)) lines.push(`${o.key}\t${o.size}\t${o.sha256}\n`);
        await writeFile(join(dir, 'storage.txt'), lines.join(''));
        rec.objects = lines.length;

        await writeFile(join(dir, 'version.txt'), `${io.version()}\n`);
        await writeRec();
        for (const p of await walk(dir)) await chmod(p, (await stat(p)).isDirectory() ? 0o700 : 0o600);
        await chmod(dir, 0o700);
        await writeFile(join(dir, 'COMPLETE'), '', { mode: 0o600 });
      } catch (err) {
        rec.error = err instanceof Error ? err.message : String(err);
        // A failed run keeps only run.json, with its error. Its dumps and files are of no use, and on a
        // full disk they are what is in the way.
        for (const e of await readdir(dir).catch(() => [] as string[])) {
          if (e !== 'run.json') await rm(join(dir, e), { recursive: true, force: true }).catch(() => {});
        }
        await writeRec().catch(() => {});
        deps.logger.error({ backup: name, err: rec.error }, 'backup failed');
      }
      // Outside the try: the backup is complete, and an error removing old ones must not undo it.
      // A run that lost its lock keeps its complete backup but removes nothing (Codex review B4).
      if (rec.error === null && stillHeld()) {
        await prune((await getSchedule()).keepDays, stillHeld).catch((err: unknown) => {
          deps.logger.warn({ err }, 'backup: could not remove old backups after the run');
        });
      }
      current = null;
      const entry = await entryOf(name);
      await deps.audit(actor, {
        action: 'backup.run', entityType: 'backup', entityId: name,
        metadata: { complete: entry.complete, error: entry.error, sizeBytes: entry.sizeBytes },
      });
      return entry;
    }
  }

  function start(actor: AuditActor): Promise<{ name: string }> {
    return new Promise((resolve, reject) => {
      let begun = false;
      run(actor, (name) => { begun = true; resolve({ name }); }).catch((err: unknown) => {
        if (!begun) { reject(err); return; }
        deps.logger.error({ err }, 'backup started in the background failed');
      });
    });
  }

  async function open(name: string, actor: AuditActor): Promise<Readable> {
    if (!BACKUP_NAME.test(name)) throw new BackupNotFoundError(name);
    const dir = join(root, name);
    if (!(await exists(join(dir, 'COMPLETE')))) throw new BackupNotFoundError(name);
    const paths = await walk(dir);
    await deps.audit(actor, { action: 'backup.export', entityType: 'backup', entityId: name });
    const tar = pack();
    void (async () => {
      try {
        for (const p of paths) {
          const st = await stat(p);
          const entryName = `${name}/${relative(dir, p)}`;
          if (st.isDirectory()) { tar.entry({ name: entryName, type: 'directory', mode: 0o700 }); continue; }
          await new Promise<void>((resolve, reject) => {
            const sink = tar.entry({ name: entryName, size: st.size, mode: 0o600 }, (err) => (err ? reject(err) : resolve()));
            createReadStream(p).on('error', reject).pipe(sink);
          });
        }
        tar.finalize();
      } catch (err) {
        tar.destroy(err instanceof Error ? err : new Error(String(err)));
      }
    })();
    // tar-stream gives a streamx stream; Readable.from makes it the Node stream callers pipe.
    return Readable.from(tar);
  }

  return {
    run: (actor) => run(actor),
    start,
    async lastStartedAt() {
      const all = await names();
      return all.length ? new Date(nameTime(all[all.length - 1]!)) : null;
    },
    async list() {
      const out: BackupEntry[] = [];
      const all = (await names()).reverse();
      // Only the newest folder can be a run going on in another process.
      const elsewhere = current === null && all.length > 0 && (await deps.lockHeld?.().catch(() => false) ?? false);
      for (const [i, n] of all.entries()) out.push(await entryOf(n, i === 0 && elsewhere));
      return out;
    },
    getSchedule,
    async setSchedule(s, actor) {
      checkBackupSchedule(s);
      const before = await getSchedule();
      const after = { enabled: s.enabled, time: s.time, keepDays: s.keepDays };
      await deps.settings.set(BACKUP_SCHEDULE_KEY, JSON.stringify(after), actor.actorId ?? null);
      await deps.audit(actor, { action: 'backup.schedule.change', entityType: 'backup-schedule', entityId: BACKUP_SCHEDULE_KEY, before, after });
      return after;
    },
    open,
  };
}

/** The service on a process with no backups volume (dev, tests, the CLI's local mode): every call
 *  says so instead of writing backups somewhere nobody looks. */
export function unavailableBackups(): BackupService {
  const no = async (): Promise<never> => { throw new BackupUnavailableError(); };
  return { run: no, start: no, list: no, lastStartedAt: no, getSchedule: no, setSchedule: no, open: no };
}

const LOST_LOCK = 'lost the backup lock; another backup may have started';

/** Any fixed number: the Postgres advisory lock one backup run holds. */
export const BACKUP_LOCK = 7_302_118_442;
