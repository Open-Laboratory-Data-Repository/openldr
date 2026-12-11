import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, statSync, readdirSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extract } from 'tar-stream';
import {
  createBackupService, unavailableBackups, backupsAvailable, BackupBusyError, BackupRefusedError, BackupRuleError, BackupNotFoundError,
  type BackupIo, type BackupSchedule,
} from './backups';
import type { AuditActor, AuditDetails } from './record-audit';

const KEY = 'k'.repeat(64);
const ENV = `POSTGRES_PASSWORD=p\nSECRETS_ENCRYPTION_KEY=${KEY}\nAUTH_ADAPTER=local\n`;
const ACTOR: AuditActor = { actorType: 'user', actorId: 'u1', actorName: 'cuadmin' };
const CFG = {
  TARGET_STORE_ADAPTER: 'pg' as const,
  INTERNAL_DATABASE_URL: 'postgres://openldr:p@postgres:5432/openldr',
  TARGET_DATABASE_URL: 'postgres://openldr:p@postgres:5432/openldr_target',
};

function fakeIo(over: Partial<BackupIo> = {}): BackupIo {
  return {
    listDatabases: async () => ['openldr', 'openldr_target'],
    dumpGlobals: async (to) => writeFileSync(to, 'create role openldr;'),
    dumpDatabase: async (name, to) => writeFileSync(to, `dump of ${name}`),
    copyBucket: async function* (toDir) {
      mkdirSync(join(toDir, 'reports'), { recursive: true });
      writeFileSync(join(toDir, 'reports', 'a.pdf'), 'pdf');
      yield { key: 'reports/a.pdf', size: 3, sha256: 'abc' };
    },
    readMountedEnv: async () => ENV,
    copyTrust: async (toDir) => { mkdirSync(toDir, { recursive: true }); writeFileSync(join(toDir, 'ca.pem'), 'pem'); },
    version: () => '0.1.25',
    ...over,
  };
}

function memSettings() {
  const m = new Map<string, string>();
  return {
    get: async (k: string) => (m.has(k) ? { key: k, value: m.get(k)!, updatedAt: new Date(), updatedBy: null } : null),
    getAll: async () => [],
    set: async (k: string, v: string) => { m.set(k, v); },
  };
}

let root: string;
let audits: { actor: AuditActor; d: AuditDetails }[];
let clock: Date;
let settings: ReturnType<typeof memSettings>;

function service(over: { io?: Partial<BackupIo>; lock?: <T>(fn: (stillHeld: () => boolean) => Promise<T>) => Promise<T>; lockHeld?: () => Promise<boolean>; cfg?: Record<string, unknown>; runningKey?: string } = {}) {
  return createBackupService({
    root,
    io: fakeIo(over.io),
    settings: settings as never,
    audit: async (actor, d) => { audits.push({ actor, d }); },
    lock: over.lock ?? (async (fn) => fn(() => true)),
    lockHeld: over.lockHeld,
    runningKey: over.runningKey ?? KEY,
    cfg: { ...CFG, ...over.cfg } as never,
    now: () => clock,
    logger: { info() {}, warn() {}, error() {} } as never,
  });
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'backups-'));
  audits = [];
  settings = memSettings();
  clock = new Date('2026-12-11T02:00:05Z');
});

describe('backup run', () => {
  it('a run writes every part, COMPLETE last, and list shows it complete', async () => {
    const s = service();
    const e = await s.run(ACTOR);
    expect(e).toMatchObject({ name: '2026-12-11-020005', complete: true, error: null, startedBy: 'cuadmin', databases: ['openldr', 'openldr_target'], objects: 1 });
    const dir = join(root, e.name);
    for (const f of ['globals.sql', 'openldr.dump', 'openldr_target.dump', 'databases.txt', 'storage/reports/a.pdf', 'storage.txt', 'install/.env', 'install/config/trust/ca.pem', 'version.txt', 'run.json', 'COMPLETE']) {
      expect(existsSync(join(dir, f)), f).toBe(true);
    }
    expect(readFileSync(join(dir, 'databases.txt'), 'utf8')).toBe('openldr\nopenldr_target\n');
    expect(readFileSync(join(dir, 'storage.txt'), 'utf8')).toBe('reports/a.pdf\t3\tabc\n');
    expect(readFileSync(join(dir, 'version.txt'), 'utf8')).toBe('0.1.25\n');
    expect(readFileSync(join(dir, 'install/.env'), 'utf8')).toBe(ENV);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(join(dir, 'install/.env')).mode & 0o777).toBe(0o600);
    expect(statSync(join(dir, 'storage/reports/a.pdf')).mode & 0o777).toBe(0o600);
    expect(e.sizeBytes).toBeGreaterThan(0);
    expect((await s.list())[0]).toMatchObject({ name: e.name, complete: true });
    expect(audits.map((a) => a.d.action)).toEqual(['backup.run']);
  });

  it('a missing openldr_target fails the run, leaves no COMPLETE, and run.json holds the error', async () => {
    const e = await service({ io: { listDatabases: async () => ['openldr'] } }).run(ACTOR);
    expect(e.complete).toBe(false);
    expect(e.error).toBe('the openldr_target database is missing');
    expect(existsSync(join(root, e.name, 'COMPLETE'))).toBe(false);
    expect(JSON.parse(readFileSync(join(root, e.name, 'run.json'), 'utf8')).error).toBe('the openldr_target database is missing');
  });

  // Codex review 4: the installer starts Keycloak unless the first AUTH_ADAPTER line says local, and
  // a missing line means keycloak. The backup needs the keycloak database in each of those cases.
  it('keycloak is required when AUTH_ADAPTER is missing or not local', async () => {
    const base = `POSTGRES_PASSWORD=p\nSECRETS_ENCRYPTION_KEY=${KEY}\n`;
    // Codex review 5: 'local ' with a trailing space is not local to install.sh (it keeps the value as
    // written), so the backup must not call itself complete without the keycloak database.
    for (const env of [base, `${base}AUTH_ADAPTER=keycloak\n`, `${base}AUTH_ADAPTER=local \n`, `${base}AUTH_ADAPTER=local \r\n`]) {
      const e = await service({ io: { readMountedEnv: async () => env } }).run(ACTOR);
      expect(e.error).toBe('the keycloak database is missing');
      clock = new Date(clock.getTime() + 2000);
    }
  });

  it('keycloak is required when COMPOSE_PROFILES names it', async () => {
    const withKc = `${ENV}COMPOSE_PROFILES=keycloak\n`;
    const e = await service({ io: { readMountedEnv: async () => withKc } }).run(ACTOR);
    expect(e.error).toBe('the keycloak database is missing');
    clock = new Date('2026-12-11T02:00:06Z');
    const ok = await service({ io: { readMountedEnv: async () => withKc, listDatabases: async () => ['keycloak', 'openldr', 'openldr_target'] } }).run(ACTOR);
    expect(ok.complete).toBe(true);
    expect(ok.databases).toEqual(['keycloak', 'openldr', 'openldr_target']);
  });

  it('a mounted .env with a different SECRETS_ENCRYPTION_KEY fails with the restart message', async () => {
    const e = await service({ runningKey: 'other' }).run(ACTOR);
    expect(e.error).toBe('the mounted .env does not match the running install; restart OpenLDR and try again');
    expect(existsSync(join(root, e.name, 'COMPLETE'))).toBe(false);
  });

  it('a second run while the lock is held is refused with "a backup is already running"', async () => {
    const s = service({ lock: async () => { throw new BackupBusyError(); } });
    await expect(s.run(ACTOR)).rejects.toThrow('a backup is already running');
    expect(readdirSync(root)).toEqual([]);
  });

  // As the sync drain (Codex review S2b): a dropped lock connection frees the lock, so another run
  // could start. The run stops before its next dump and is recorded as failed.
  it('a run stops before its next dump when the lock connection is lost', async () => {
    let held = true;
    const dumped: string[] = [];
    const e = await service({
      lock: async (fn) => fn(() => held),
      io: { dumpDatabase: async (name, to) => { dumped.push(name); writeFileSync(to, 'x'); held = false; } },
    }).run(ACTOR);
    expect(dumped).toEqual(['openldr']);
    expect(e.complete).toBe(false);
    expect(e.error).toBe('lost the backup lock; another backup may have started');
    expect(existsSync(join(root, e.name, 'COMPLETE'))).toBe(false);
  });

  // Codex review B3: the first dump is checked too.
  it('a lock lost before the first dump stops the run before the globals dump', async () => {
    let held = true;
    let globals = 0;
    const e = await service({
      lock: async (fn) => fn(() => held),
      io: { listDatabases: async () => { held = false; return ['openldr', 'openldr_target']; }, dumpGlobals: async (to) => { globals++; writeFileSync(to, 'x'); } },
    }).run(ACTOR);
    expect(globals).toBe(0);
    expect(e.error).toBe('lost the backup lock; another backup may have started');
  });

  // Codex review B4: a run that lost its lock keeps its own complete backup but removes nothing, as
  // another run may now own the folder.
  it('a lock lost during the storage copy keeps the backup and removes no old ones', async () => {
    clock = new Date('2026-11-01T02:00:00Z'); await service().run(ACTOR);
    clock = new Date('2026-11-02T02:00:00Z'); const older = await service().run(ACTOR);
    let held = true;
    clock = new Date('2026-12-11T02:00:00Z');
    const e = await service({
      lock: async (fn) => fn(() => held),
      io: { copyBucket: async function* () { held = false; yield { key: 'a', size: 1, sha256: 'x' }; } },
    }).run(ACTOR);
    expect(e.complete).toBe(true);
    expect(existsSync(join(root, older.name))).toBe(true);
  });

  it('a bucket read error mid-copy leaves no COMPLETE', async () => {
    const e = await service({ io: { copyBucket: async function* () { yield { key: 'a', size: 1, sha256: 'x' }; throw new Error('bucket read failed'); } } }).run(ACTOR);
    expect(e.complete).toBe(false);
    expect(e.error).toBe('bucket read failed');
    expect(existsSync(join(root, e.name, 'COMPLETE'))).toBe(false);
  });

  it('a warehouse that is not the bundled PostgreSQL is refused with the spec message', async () => {
    const msg = 'backups cover the bundled PostgreSQL only; back up this warehouse with its own tools';
    await expect(service({ cfg: { TARGET_STORE_ADAPTER: 'mssql' } }).run(ACTOR)).rejects.toThrow(msg);
    await expect(service({ cfg: { TARGET_DATABASE_URL: 'postgres://u:p@warehouse.example:5432/w' } }).run(ACTOR)).rejects.toThrow(BackupRefusedError);
    expect(readdirSync(root)).toEqual([]);
  });

  // Codex review 2, N7: only the host and port were compared, so a warehouse under another name on
  // the bundled server was left out while the backup said complete.
  it('a warehouse on the bundled server under another name is refused too', async () => {
    await expect(service({ cfg: { TARGET_DATABASE_URL: 'postgres://openldr:p@postgres:5432/warehouse' } }).run(ACTOR))
      .rejects.toThrow('backups cover the bundled PostgreSQL only; back up this warehouse with its own tools');
    expect(readdirSync(root)).toEqual([]);
  });
});

describe('keep days', () => {
  async function at(iso: string, s: ReturnType<typeof service>) { clock = new Date(iso); return s.run(ACTOR); }

  it('a complete run deletes backups older than keepDays, failed ones included', async () => {
    const s = service();
    await s.setSchedule({ enabled: false, time: '02:00', keepDays: 2 }, ACTOR);
    await at('2026-12-01T02:00:00Z', s);
    await at('2026-12-02T02:00:00Z', service({ io: { listDatabases: async () => [] } }));
    const later = await at('2026-12-10T02:00:00Z', s);
    expect(readdirSync(root).sort()).toEqual([later.name]);
  });

  it('pruning keeps the newest complete backup when all are older than keepDays (a failed run deletes nothing)', async () => {
    const s = service();
    await s.setSchedule({ enabled: false, time: '02:00', keepDays: 1 }, ACTOR);
    const good = await at('2026-12-01T02:00:00Z', s);
    const failed = await at('2026-12-09T02:00:00Z', service({ io: { listDatabases: async () => [] } }));
    expect(readdirSync(root).sort()).toEqual([good.name, failed.name]);
  });

  it('pruning leaves a folder whose name is not a backup date alone', async () => {
    const s = service();
    await s.setSchedule({ enabled: false, time: '02:00', keepDays: 1 }, ACTOR);
    mkdirSync(join(root, 'keep-me'));
    mkdirSync(join(root, '2026-11-01-020000'));
    await at('2026-12-10T02:00:00Z', s);
    expect(readdirSync(root)).toContain('keep-me');
    expect(readdirSync(root)).not.toContain('2026-11-01-020000');
  });
});

describe('schedule', () => {
  it('starts off at 02:00 keeping 14 days', async () => {
    expect(await service().getSchedule()).toEqual({ enabled: false, time: '02:00', keepDays: 14 });
  });

  it('setSchedule refuses keepDays 0 and 366 and time 25:00, and audits backup.schedule.change', async () => {
    const s = service();
    const ok: BackupSchedule = { enabled: true, time: '03:30', keepDays: 7 };
    for (const bad of [{ ...ok, keepDays: 0 }, { ...ok, keepDays: 366 }, { ...ok, time: '25:00' }, { ...ok, keepDays: 1.5 }]) {
      await expect(s.setSchedule(bad, ACTOR)).rejects.toThrow(BackupRuleError);
    }
    expect(await s.setSchedule(ok, ACTOR)).toEqual(ok);
    expect(await s.getSchedule()).toEqual(ok);
    expect(audits).toHaveLength(1);
    expect(audits[0]!.d).toMatchObject({ action: 'backup.schedule.change', before: { enabled: false, time: '02:00', keepDays: 14 }, after: ok });
  });
});

describe('open', () => {
  async function entries(stream: NodeJS.ReadableStream): Promise<string[]> {
    const names: string[] = [];
    const ex = extract();
    ex.on('entry', (h, s, next) => { names.push(h.name); s.on('end', next); s.resume(); });
    const done = new Promise<void>((r) => ex.on('finish', () => r()));
    stream.pipe(ex);
    await done;
    return names.sort();
  }

  it('gives a tar of one complete backup, under its name, and audits backup.export', async () => {
    const s = service();
    const e = await s.run(ACTOR);
    const names = await entries(await s.open(e.name, ACTOR));
    expect(names).toContain(`${e.name}/COMPLETE`);
    expect(names).toContain(`${e.name}/storage/reports/a.pdf`);
    expect(audits.at(-1)!.d).toMatchObject({ action: 'backup.export', entityId: e.name });
  });

  it('open refuses ../x and an incomplete backup before reading anything', async () => {
    const s = service();
    const bad = await service({ io: { listDatabases: async () => [] } }).run(ACTOR);
    await expect(s.open('../x', ACTOR)).rejects.toThrow(BackupNotFoundError);
    await expect(s.open(bad.name, ACTOR)).rejects.toThrow(BackupNotFoundError);
    expect(audits.filter((a) => a.d.action === 'backup.export')).toHaveLength(0);
  });
});

describe('no server install', () => {
  it('every call says backups need a server install when the backups folder is missing', async () => {
    const s = unavailableBackups();
    for (const call of [() => s.run(ACTOR), () => s.list(), () => s.getSchedule(), () => s.setSchedule({ enabled: true, time: '02:00', keepDays: 3 }, ACTOR), () => s.open('2026-12-11-020005', ACTOR)]) {
      await expect(call()).rejects.toThrow('backups need a server install');
    }
  });
});

describe('final review fixes', () => {
  it('a failed run keeps only run.json, so a run that filled the disk frees its own space', async () => {
    const e = await service({ io: { copyBucket: async function* () { throw new Error('ENOSPC: no space left on device'); } } }).run(ACTOR);
    expect(e.error).toBe('ENOSPC: no space left on device');
    expect(readdirSync(join(root, e.name))).toEqual(['run.json']);
  });

  it('before a run, backups older than keepDays go, and the newest complete one stays', async () => {
    const s = service();
    await s.setSchedule({ enabled: false, time: '02:00', keepDays: 1 }, ACTOR);
    clock = new Date('2026-12-01T02:00:00Z'); const good = await s.run(ACTOR);
    clock = new Date('2026-12-02T02:00:00Z'); const old = await service({ io: { listDatabases: async () => [] } }).run(ACTOR);
    clock = new Date('2026-12-10T02:00:00Z'); const now = await service({ io: { listDatabases: async () => [] } }).run(ACTOR);
    expect(readdirSync(root).sort()).toEqual([good.name, now.name]);
    expect(old.complete).toBe(false);
  });

  it('a run in progress lists as running, with no error', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const s = service({ io: { dumpGlobals: async (to) => { writeFileSync(to, 'x'); await gate; } } });
    const done = s.run(ACTOR);
    await new Promise((r) => setTimeout(r, 20));
    expect((await s.list())[0]).toMatchObject({ running: true, complete: false, error: null });
    release();
    expect(await done).toMatchObject({ running: false, complete: true });
  });

  it('a run another process holds the lock for lists as running, not stopped (the CLI runs in its own process)', async () => {
    mkdirSync(join(root, '2026-12-10-020000'));
    writeFileSync(join(root, '2026-12-10-020000', 'run.json'), JSON.stringify({ startedAt: '2026-12-10T02:00:00.000Z', startedBy: 'System', error: null }));
    expect((await service({ lockHeld: async () => true }).list())[0]).toMatchObject({ running: true, complete: false, error: null });
    expect((await service({ lockHeld: async () => false }).list())[0]).toMatchObject({ running: false, error: 'stopped before it finished' });
  });

  it('a cleanup error after COMPLETE keeps the new backup complete', async () => {
    const old = join(root, '2026-11-01-000000', 'stuck');
    mkdirSync(old, { recursive: true });
    writeFileSync(join(old, 'f'), 'x');
    chmodSync(old, 0o500);
    try {
      const e = await service().run(ACTOR);
      expect(e).toMatchObject({ complete: true, error: null });
      expect(existsSync(join(root, e.name, 'COMPLETE'))).toBe(true);
      expect(existsSync(join(root, e.name, 'globals.sql'))).toBe(true);
    } finally {
      chmodSync(old, 0o700);
    }
  });

  it('a folder a stopped run left behind reads "stopped before it finished"', async () => {
    mkdirSync(join(root, '2026-12-10-020000'));
    writeFileSync(join(root, '2026-12-10-020000', 'run.json'), JSON.stringify({ startedAt: '2026-12-10T02:00:00.000Z', startedBy: 'System', error: null }));
    expect((await service().list())[0]).toMatchObject({ running: false, complete: false, error: 'stopped before it finished' });
  });

  it('start answers with the name once the run has begun, and the run goes on to finish', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const s = service({ io: { dumpGlobals: async (to) => { writeFileSync(to, 'x'); await gate; } } });
    const started = await s.start(ACTOR);
    expect(started).toEqual({ name: '2026-12-11-020005' });
    expect((await s.list())[0]!.running).toBe(true);
    release();
    await new Promise((r) => setTimeout(r, 50));
    expect((await s.list())[0]).toMatchObject({ complete: true, running: false });
  });

  it('start is refused with the busy error while another run holds the lock', async () => {
    await expect(service({ lock: async () => { throw new BackupBusyError(); } }).start(ACTOR)).rejects.toThrow(BackupBusyError);
  });

  it('lastStartedAt reads the newest backup name and stats no file', async () => {
    const s = service();
    expect(await s.lastStartedAt()).toBeNull();
    mkdirSync(join(root, '2026-12-09-020000'));
    mkdirSync(join(root, '2026-12-10-020007'));
    expect((await s.lastStartedAt())?.toISOString()).toBe('2026-12-10T02:00:07.000Z');
  });

  it('backups are available only with the backups folder and the mounted .env both present', () => {
    expect(backupsAvailable(() => true)).toBe(true);
    expect(backupsAvailable((p) => p === '/var/lib/openldr-backups')).toBe(false);
    expect(backupsAvailable(() => false)).toBe(false);
  });

  it('without them, every call says this install needs the release\'s compose file', async () => {
    await expect(unavailableBackups().list()).rejects.toThrow("backups need a server install with this release's docker-compose.yml");
  });
});
