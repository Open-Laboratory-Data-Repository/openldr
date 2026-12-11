import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { createBackupService, BackupBusyError, type AppContext, type BackupIo } from '@openldr/bootstrap';
import { registerBackupRoutes } from './backups-routes';

// These tests pin the wire shape. The service is the real one, on a temp folder with a fake
// BackupIo, so a refusal here is the service's own refusal.
const KEY = 'k'.repeat(64);

function setup(o: { capabilities?: string[]; busy?: boolean; cfg?: Record<string, unknown>; timezone?: string } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'backup-routes-'));
  const rows = new Map<string, string>();
  const audits: string[] = [];
  const io: BackupIo = {
    listDatabases: async () => ['openldr', 'openldr_target'],
    dumpGlobals: async (to) => writeFileSync(to, 'g'),
    dumpDatabase: async (_n, to) => writeFileSync(to, 'd'),
    copyBucket: async function* (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'a'), 'a'); yield { key: 'a', size: 1, sha256: 'x' }; },
    readMountedEnv: async () => `SECRETS_ENCRYPTION_KEY=${KEY}\nAUTH_ADAPTER=local\n`,
    copyTrust: async (dir) => { mkdirSync(dir, { recursive: true }); },
    version: () => '0.1.25',
  };
  const backups = createBackupService({
    root, io,
    settings: {
      get: async (key: string) => (rows.has(key) ? { key, value: rows.get(key)!, updatedAt: new Date(0), updatedBy: null } : null),
      getAll: async () => [],
      set: async (key: string, value: string) => void rows.set(key, value),
    } as never,
    audit: async (_a, d) => void audits.push(d.action),
    lock: o.busy ? async () => { throw new BackupBusyError(); } : async (fn) => fn(() => true),
    runningKey: KEY,
    cfg: { TARGET_STORE_ADAPTER: 'pg', INTERNAL_DATABASE_URL: 'postgres://u:p@postgres:5432/openldr', TARGET_DATABASE_URL: 'postgres://u:p@postgres:5432/openldr_target', ...o.cfg } as never,
    now: () => new Date('2026-12-11T02:00:05Z'),
    logger: { info() {}, warn() {}, error() {} } as never,
  });
  const ctx = {
    backups,
    labIdentity: { tokens: async () => (o.timezone ? { timezone: o.timezone } : {}) },
    logger: { error() {}, warn() {}, info() {}, debug() {} },
  } as unknown as AppContext;
  const app = Fastify();
  app.addHook('onRequest', async (req) => {
    req.user = { id: 'u-ada', username: 'ada', displayName: null, roles: ['lab_admin'], capabilities: o.capabilities ?? ['backups.manage'] } as never;
  });
  registerBackupRoutes(app, ctx);
  return { app, root, audits };
}

describe('backup routes', () => {
  it('every route answers 403 without backups.manage', async () => {
    const { app } = setup({ capabilities: [] });
    for (const [method, url] of [['GET', '/api/backups'], ['POST', '/api/backups'], ['GET', '/api/backups/schedule'], ['PUT', '/api/backups/schedule'], ['GET', '/api/backups/2026-12-11-020005/download']] as const) {
      const r = await app.inject({ method, url, payload: method === 'PUT' ? { enabled: true, time: '02:00', keepDays: 3 } : undefined });
      expect(r.statusCode, `${method} ${url}`).toBe(403);
    }
  });

  it('POST /api/backups runs one and answers 201 with the entry; GET lists it', async () => {
    const { app, audits } = setup();
    const r = await app.inject({ method: 'POST', url: '/api/backups' });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ name: '2026-12-11-020005', complete: true, error: null, startedBy: 'ada', databases: ['openldr', 'openldr_target'], objects: 1 });
    const list = await app.inject({ method: 'GET', url: '/api/backups' });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toHaveLength(1);
    expect(list.json()[0]).toMatchObject({ name: '2026-12-11-020005', complete: true });
    expect(audits).toEqual(['backup.run']);
  });

  it('POST /api/backups?background=1 answers 202 with the name at once, so the gateway never times out', async () => {
    const { app } = setup();
    const r = await app.inject({ method: 'POST', url: '/api/backups?background=1' });
    expect(r.statusCode).toBe(202);
    expect(r.json()).toEqual({ name: '2026-12-11-020005' });
    await new Promise((res) => setTimeout(res, 50));
    expect((await app.inject({ method: 'GET', url: '/api/backups' })).json()[0]).toMatchObject({ complete: true, running: false });
  });

  it('POST /api/backups?background=1 answers 409 while a run holds the lock', async () => {
    const r = await setup({ busy: true }).app.inject({ method: 'POST', url: '/api/backups?background=1' });
    expect(r.statusCode).toBe(409);
  });

  it('POST /api/backups answers 409 with the message while a run holds the lock', async () => {
    const r = await setup({ busy: true }).app.inject({ method: 'POST', url: '/api/backups' });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual({ error: 'a backup is already running' });
  });

  it('POST /api/backups answers 400 when the warehouse is not the bundled PostgreSQL', async () => {
    const r = await setup({ cfg: { TARGET_STORE_ADAPTER: 'mssql' } }).app.inject({ method: 'POST', url: '/api/backups' });
    expect(r.statusCode).toBe(400);
    expect(r.json()).toEqual({ error: 'backups cover the bundled PostgreSQL only; back up this warehouse with its own tools' });
  });

  it('GET /api/backups/schedule gives the schedule and the lab time zone', async () => {
    const r = await setup({ timezone: 'Africa/Dar_es_Salaam' }).app.inject({ method: 'GET', url: '/api/backups/schedule' });
    expect(r.json()).toEqual({ enabled: false, time: '02:00', keepDays: 14, timezone: 'Africa/Dar_es_Salaam' });
    const none = await setup().app.inject({ method: 'GET', url: '/api/backups/schedule' });
    expect(none.json().timezone).toBeNull();
  });

  it('PUT /api/backups/schedule saves it, and answers 400 on a rule error', async () => {
    const { app, audits } = setup();
    const ok = await app.inject({ method: 'PUT', url: '/api/backups/schedule', payload: { enabled: true, time: '03:30', keepDays: 7 } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ enabled: true, time: '03:30', keepDays: 7 });
    expect(audits).toEqual(['backup.schedule.change']);
    const bad = await app.inject({ method: 'PUT', url: '/api/backups/schedule', payload: { enabled: true, time: '25:00', keepDays: 7 } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: 'time must be HH:MM, from 00:00 to 23:59' });
  });

  it('download gives a tar with the attachment name', async () => {
    const { app, audits } = setup();
    await app.inject({ method: 'POST', url: '/api/backups' });
    const r = await app.inject({ method: 'GET', url: '/api/backups/2026-12-11-020005/download' });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('application/x-tar');
    expect(r.headers['content-disposition']).toBe('attachment; filename="openldr-backup-2026-12-11-020005.tar"');
    expect(r.rawPayload.length).toBeGreaterThan(512);
    expect(audits).toEqual(['backup.run', 'backup.export']);
  });

  it('download answers 404 for ../x and for a name with no backup', async () => {
    const { app } = setup();
    for (const url of ['/api/backups/..%2Fx/download', '/api/backups/2026-01-01-000000/download']) {
      const r = await app.inject({ method: 'GET', url });
      expect(r.statusCode, url).toBe(404);
      expect(r.json()).toEqual({ error: 'not-found' });
    }
  });
});
