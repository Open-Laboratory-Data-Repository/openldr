// openldr backup (design docs/superpowers/specs/2026-12-11-openldr-backup-design.md).
//
// One service for the routes, the CLI and the nightly schedule. It runs inside the api, as the api's
// user, and writes one dated folder per run into the api's own `backups` volume. COMPLETE is written
// last: a folder without it is a failed run, never listed as good, never exported, never restored.
import { chmod, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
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
  startedBy: string;
  error: string | null;
  databases: string[];
  objects: number;
}

export interface BackupService {
  run(actor: AuditActor): Promise<BackupEntry>;
  list(): Promise<BackupEntry[]>;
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
  constructor() { super('backups need a server install'); this.name = 'BackupUnavailableError'; }
}

/** Where the api image mounts the `backups` volume. */
export const BACKUP_ROOT = '/var/lib/openldr-backups';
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
  /** Runs fn holding the backup lock; throws BackupBusyError when another run holds it. */
  lock: <T>(fn: () => Promise<T>) => Promise<T>;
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

  async function entryOf(name: string): Promise<BackupEntry> {
    const dir = join(root, name);
    let rec: Partial<BackupEntry>;
    try { rec = JSON.parse(await readFile(join(dir, 'run.json'), 'utf8')) as Partial<BackupEntry>; } catch { rec = { error: 'no run record' }; }
    let size = 0;
    for (const p of await walk(dir)) { const st = await stat(p); if (st.isFile()) size += st.size; }
    return {
      name,
      startedAt: rec.startedAt ?? new Date(nameTime(name)).toISOString(),
      sizeBytes: size,
      complete: await exists(join(dir, 'COMPLETE')),
      startedBy: rec.startedBy ?? '',
      error: rec.error ?? null,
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

  /** After a complete run only: removes dated folders older than keepDays. The run just made is the
   *  newest complete backup and is kept, so a complete backup always stays. */
  async function prune(keep: string, keepDays: number): Promise<void> {
    const cutoff = now().getTime() - keepDays * 86_400_000;
    for (const n of await names()) {
      if (n === keep || nameTime(n) >= cutoff) continue;
      await rm(join(root, n), { recursive: true, force: true });
      deps.logger.info({ backup: n }, 'backup: removed, older than the keep days');
    }
  }

  function refuseOtherWarehouse(): void {
    if (deps.cfg.TARGET_STORE_ADAPTER !== 'pg') throw new BackupRefusedError(OTHER_WAREHOUSE);
    const t = hostPort(deps.cfg.TARGET_DATABASE_URL);
    if (t !== null && t !== hostPort(deps.cfg.INTERNAL_DATABASE_URL)) throw new BackupRefusedError(OTHER_WAREHOUSE);
  }

  async function run(actor: AuditActor): Promise<BackupEntry> {
    refuseOtherWarehouse();
    return deps.lock(async () => {
      const started = now();
      const name = backupName(started);
      const dir = join(root, name);
      await mkdir(root, { recursive: true });
      await mkdir(dir, { mode: 0o700 });
      const rec = {
        startedAt: started.toISOString(), startedBy: actor.actorName ?? actor.actorId ?? '',
        error: null as string | null, databases: [] as string[], objects: 0,
      };
      const writeRec = () => writeFile(join(dir, 'run.json'), JSON.stringify(rec, null, 2) + '\n', { mode: 0o600 });
      await writeRec();
      try {
        const envText = await io.readMountedEnv();
        const env = parseEnvText(envText);
        if (!deps.runningKey || env.SECRETS_ENCRYPTION_KEY !== deps.runningKey) throw new Error(STALE_ENV);
        const required = [...REQUIRED_DATABASES];
        if ((env.COMPOSE_PROFILES ?? '').split(',').map((p) => p.trim()).includes('keycloak')) required.push('keycloak');
        const present = await io.listDatabases();
        for (const db of required) if (!present.includes(db)) throw new Error(`the ${db} database is missing`);
        const dbs = present.filter((d) => KNOWN_DATABASES.includes(d)).sort();

        await io.dumpGlobals(join(dir, 'globals.sql'));
        for (const db of dbs) await io.dumpDatabase(db, join(dir, `${db}.dump`));
        await writeFile(join(dir, 'databases.txt'), dbs.map((d) => `${d}\n`).join(''));
        rec.databases = dbs;

        await mkdir(join(dir, 'install', 'config'), { recursive: true });
        await writeFile(join(dir, 'install', '.env'), envText);
        await io.copyTrust(join(dir, 'install', 'config', 'trust'));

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
        await prune(name, (await getSchedule()).keepDays);
      } catch (err) {
        rec.error = err instanceof Error ? err.message : String(err);
        await writeRec().catch(() => {});
        deps.logger.error({ backup: name, err: rec.error }, 'backup failed');
      }
      const entry = await entryOf(name);
      await deps.audit(actor, {
        action: 'backup.run', entityType: 'backup', entityId: name,
        metadata: { complete: entry.complete, error: entry.error, sizeBytes: entry.sizeBytes },
      });
      return entry;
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
    run,
    async list() {
      const out: BackupEntry[] = [];
      for (const n of (await names()).reverse()) out.push(await entryOf(n));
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
  return { run: no, list: no, getSchedule: no, setSchedule: no, open: no };
}

/** Any fixed number: the Postgres advisory lock one backup run holds. */
export const BACKUP_LOCK = 7_302_118_442;
