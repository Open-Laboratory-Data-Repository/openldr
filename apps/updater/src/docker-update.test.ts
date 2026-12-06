import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import { INSTALL_FILES, type ImagesList } from '@openldr/release/images-list';
import { IMAGE_NAMES } from '@openldr/release';
import { writeUpdateRequest, type UpdateRequest } from '@openldr/bootstrap/update-files';
import { fsyncPath, pendingHandOff, resumeDockerUpdate, runDockerUpdate, type DockerUpdateDeps } from './docker-update';

// Central management slice 5: the Docker helper's update, with fake docker, compose and Postgres
// tools on a real temporary install folder, state volume and shared update folder.

const ATTEMPT = '7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e';
const NEXT = '22222222-2222-4222-8222-222222222222';
const T0 = new Date('2026-11-30T18:00:00.000Z');
const ENV = [
  'OPENLDR_VERSION=0.1.15',
  'COMPOSE_PROFILES=keycloak',
  'TARGET_STORE_ADAPTER=pg',
  'INTERNAL_DATABASE_URL=postgres://openldr:pw@postgres:5432/openldr',
  'TARGET_DATABASE_URL=postgres://openldr:pw@postgres:5432/openldr_target',
  'POSTGRES_PASSWORD=pw',
  '',
].join('\n');
const request = (over: Partial<UpdateRequest> = {}): UpdateRequest => ({
  attempt: ATTEMPT, version: '0.1.16', from: '0.1.15', revision: 3,
  approver: { id: 'u1', name: 'site-admin', capabilities: ['central.approve'] },
  reviewed: {}, done: [], then: 'finish', requestedAt: T0.toISOString(), ...over,
});

interface Options { startsNew?: boolean; failPg?: (tool: string, args: string[]) => boolean; prepareError?: string; free?: number; env?: string; failNewUp?: boolean; sizesError?: string; noRealm?: boolean; images?: (svc: string[]) => Record<string, string> }

function setup(o: Options = {}) {
  const top = mkdtempSync(join(tmpdir(), 'openldr-docker-update-'));
  const installDir = join(top, 'install');
  const stateDir = join(top, 'state');
  const dataDir = join(top, 'data');
  mkdirSync(join(installDir, 'config', 'keycloak'), { recursive: true });
  mkdirSync(stateDir);
  mkdirSync(join(dataDir, 'update'), { recursive: true });
  writeFileSync(join(installDir, '.env'), o.env ?? ENV);
  for (const f of INSTALL_FILES) if (!(o.noRealm && f.asset === 'openldr-realm.json')) writeFileSync(join(installDir, f.installed), `old ${f.asset}\n`);
  const filesDir = join(top, 'new-files');
  mkdirSync(filesDir);
  for (const f of INSTALL_FILES) writeFileSync(join(filesDir, f.asset), `new ${f.asset}\n`);
  const list: ImagesList = { version: '0.1.16', images: IMAGE_NAMES.map((name) => ({ name, digest: `sha256:${'1'.repeat(64)}` })), files: INSTALL_FILES.map((f) => ({ asset: f.asset, sha256: '0'.repeat(64) })), manual: null };
  const log: string[] = [];
  let clock = T0.getTime();
  let prepares = 0;
  const deps: DockerUpdateDeps = {
    installDir, stateDir, dataDir, registry: 'ghcr.io/x',
    compose: async (args) => {
      log.push(`compose ${args.join(' ')}`);
      const env = readFileSync(join(installDir, '.env'), 'utf8');
      if (args[0] === 'up' && env.includes('OPENLDR_VERSION=0.1.16') && o.failNewUp) throw new Error('container api exited (1)');
      // The new api says it started once it listens; a broken one never does.
      if (args[0] === 'up' && env.includes('OPENLDR_VERSION=0.1.16') && o.startsNew !== false) {
        const req = JSON.parse(readFileSync(join(stateDir, 'attempt.json'), 'utf8')) as { attempt: string };
        writeFileSync(join(dataDir, 'update', `started-${req.attempt}`), 'x');
      }
    },
    docker: async (args) => { log.push(`docker ${args.join(' ')}`); },
    pg: async (tool, args) => {
      log.push(`${tool} ${args.join(' ')}`);
      if (o.failPg?.(tool, args)) throw new Error(`${tool} failed`);
      if (tool === 'pg_dump') writeFileSync(args[args.indexOf('-f') + 1]!, 'dump');
    },
    freeBytes: () => o.free ?? 10_000_000,
    dbSizes: async () => { if (o.sizesError) throw new Error(o.sizesError); return 1_000_000; },
    serviceImages: async (svc) => (o.images ? o.images(svc) : Object.fromEntries(svc.map((n) => [n, imageId(n)]))),
    oldApiHealthy: async () => true,
    prepare: async () => {
      prepares++;
      if (o.prepareError) throw new Error(o.prepareError);
      return { list, filesDir };
    },
    now: () => new Date(clock),
    sleep: async (ms) => { clock += ms; },
    log: () => {},
    // Each flush, with the checkpoint step it happened under, so a test can see a file reached the
    // disk before the next step was recorded.
    flush: (path) => {
      const at = existsSync(join(stateDir, 'attempt.json')) ? (JSON.parse(readFileSync(join(stateDir, 'attempt.json'), 'utf8')) as { step: string }).step : 'none';
      log.push(`flush ${relative(top, path) || '.'} @${at}`);
    },
  };
  const env = () => readFileSync(join(installDir, '.env'), 'utf8');
  const result = () => existsSync(join(dataDir, 'update', 'result.json')) ? JSON.parse(readFileSync(join(dataDir, 'update', 'result.json'), 'utf8')) as Record<string, string> : null;
  const step = () => (JSON.parse(readFileSync(join(stateDir, 'attempt.json'), 'utf8')) as { step: string }).step;
  const checkpoint = (attempt: Record<string, unknown>) => writeFileSync(join(stateDir, 'attempt.json'), JSON.stringify({ attempt: ATTEMPT, version: '0.1.16', from: '0.1.15', revision: 3, ...attempt }));
  const installed = (asset: string) => readFileSync(join(installDir, INSTALL_FILES.find((f) => f.asset === asset)!.installed), 'utf8');
  /** The backup a checkpoint past `prepared` has: the old .env and the old images' ids. */
  const seedOld = () => {
    mkdirSync(join(stateDir, `backup-${ATTEMPT}`, 'old'), { recursive: true });
    writeFileSync(join(stateDir, `backup-${ATTEMPT}`, 'old', '.env'), o.env ?? ENV);
    writeFileSync(join(stateDir, `backup-${ATTEMPT}`, 'old', 'images.json'), JSON.stringify(Object.fromEntries(['api', 'studio', 'web', 'gateway', 'keycloak'].map((n) => [n, imageId(n)]))));
  };
  return { deps, log, installDir, stateDir, dataDir, env, result, step, checkpoint, installed, seedOld, prepares: () => prepares, clock: () => clock };
}
/** A real-looking image id per service, 64 hex digits. */
const imageId = (svc: string) => `sha256:${createHash('sha256').update(svc).digest('hex')}`;
const first = (log: string[], prefix: string) => log.findIndex((l) => l.startsWith(prefix));
const last = (log: string[], prefix: string) => log.map((l, i) => (l.startsWith(prefix) ? i : -1)).filter((i) => i >= 0).at(-1) ?? -1;

describe('runDockerUpdate', () => {
  it('a good update: prepare, pull by digest, stop the app services, dump, swap, start, applied', async () => {
    const s = setup();
    mkdirSync(join(s.stateDir, 'backup-11111111-1111-4111-8111-111111111111'), { recursive: true });
    writeUpdateRequest(s.dataDir, request());
    expect(await runDockerUpdate(s.deps)).toBe('applied');
    expect(s.log).toContain(`docker pull ghcr.io/x/openldr-api@sha256:${'1'.repeat(64)}`);
    expect(s.log).toContain(`docker tag ghcr.io/x/openldr-api@sha256:${'1'.repeat(64)} ghcr.io/x/openldr-api:0.1.16`);
    expect(s.log).toContain('compose stop api studio web gateway keycloak');
    expect(s.log.filter((l) => l.startsWith('pg_dump'))).toHaveLength(3);
    expect(s.log.filter((l) => l.startsWith('pg_restore --list'))).toHaveLength(3);
    expect(s.log).toContain('compose up -d --pull never api studio web gateway keycloak');
    expect(s.log.join('\n')).not.toMatch(/^compose.*updater/m);
    expect(first(s.log, 'docker pull')).toBeLessThan(first(s.log, 'compose stop'));
    expect(first(s.log, 'compose stop')).toBeLessThan(first(s.log, 'pg_dump'));
    expect(last(s.log, 'pg_restore --list')).toBeLessThan(first(s.log, 'compose up'));
    expect(s.env()).toContain('OPENLDR_VERSION=0.1.16');
    expect(s.env()).toContain('COMPOSE_PROFILES=keycloak');
    expect(s.installed('garage.toml')).toBe('new garage.toml\n');
    expect(statSync(join(s.installDir, 'renew-cert.sh')).mode & 0o777).toBe(0o755);
    expect(s.step()).toBe('done');
    expect(readdirSync(s.stateDir).filter((n) => n.startsWith('backup-'))).toEqual([`backup-${ATTEMPT}`]);
  });

  it('no started file within 600 s: services stopped, old files and databases back, old version started, rolled back', async () => {
    const s = setup({ startsNew: false });
    writeUpdateRequest(s.dataDir, request());
    expect(await runDockerUpdate(s.deps)).toBe('rolled_back');
    expect(s.clock() - T0.getTime()).toBeGreaterThanOrEqual(600_000);
    expect(s.env()).toContain('OPENLDR_VERSION=0.1.15');
    expect(s.installed('garage.toml')).toBe('old garage.toml\n');
    for (const db of ['openldr', 'openldr_target', 'keycloak']) {
      expect(s.log).toContain(`dropdb --if-exists --force ${db}`);
      expect(s.log).toContain(`createdb ${db}`);
      expect(s.log.some((l) => l.startsWith('pg_restore --exit-on-error') && l.includes(` ${db} `))).toBe(true);
    }
    expect(s.result()).toMatchObject({ attempt: ATTEMPT, outcome: 'rolled_back', error: 'OpenLDR 0.1.16 did not start within 600 seconds, so 0.1.15 was put back.' });
    expect(last(s.log, 'pg_restore --exit-on-error')).toBeLessThan(last(s.log, 'compose up'));
    expect(s.step()).toBe('done');
  });

  it('a restore that fails leaves the services stopped, with a result saying so', async () => {
    const s = setup({ startsNew: false, failPg: (tool) => tool === 'createdb' });
    writeUpdateRequest(s.dataDir, request());
    expect(await runDockerUpdate(s.deps)).toBe('failed');
    expect(s.result()!.error).toMatch(/left stopped/);
    const ups = s.log.filter((l) => l.startsWith('compose up'));
    expect(ups).toHaveLength(1);
  });

  it('a refusal before anything stops writes a failed result and stops nothing', async () => {
    for (const o of [{ prepareError: 'IMAGES for 0.1.16 is not signed by a key this install trusts, so it was not used.' }, { free: 1 }]) {
      const s = setup(o);
      writeUpdateRequest(s.dataDir, request());
      expect(await runDockerUpdate(s.deps)).toBe('failed');
      expect(s.log.filter((l) => l.startsWith('compose'))).toEqual([]);
      expect(s.result()).toMatchObject({ attempt: ATTEMPT, outcome: 'failed' });
    }
  });

  it('a warehouse on another server is refused before anything stops', async () => {
    const s = setup({ env: ENV.replace('@postgres:5432/openldr_target', '@warehouse.lab:5432/openldr_target') });
    writeUpdateRequest(s.dataDir, request());
    expect(await runDockerUpdate(s.deps)).toBe('failed');
    expect(s.result()!.error).toMatch(/not on this server's own Postgres/);
    expect(s.prepares()).toBe(0);
  });

  it('no request, or a request that does not read: nothing happens', async () => {
    const s = setup();
    expect(await runDockerUpdate(s.deps)).toBe('none');
    writeFileSync(join(s.dataDir, 'update', 'request.json'), JSON.stringify({ ...request(), version: '1234567890.0.0' }));
    expect(await runDockerUpdate(s.deps)).toBe('none');
    expect(s.prepares()).toBe(0);
    expect(s.result()).toBeNull();
  });

  it('a .env already set to the target, with the request still from the old version, is refused, not left waiting (Codex #784)', async () => {
    const s = setup({ env: ENV.replace('OPENLDR_VERSION=0.1.15', 'OPENLDR_VERSION=0.1.16') });
    writeUpdateRequest(s.dataDir, request());
    expect(await runDockerUpdate(s.deps)).toBe('failed');
    expect(s.result()).toMatchObject({ outcome: 'failed', from: '0.1.15' });
    expect(s.log.filter((l) => l.startsWith('compose'))).toEqual([]);
    expect(s.prepares()).toBe(0);
  });

  it('a finished attempt id is never run again, and a new one waits for an active attempt (Codex #759)', async () => {
    const s = setup();
    writeUpdateRequest(s.dataDir, request());
    expect(await runDockerUpdate(s.deps)).toBe('applied');
    writeFileSync(join(s.installDir, '.env'), ENV);
    expect(await runDockerUpdate(s.deps)).toBe('none');
    expect(s.prepares()).toBe(1);
    const t = setup({ startsNew: false });
    t.seedOld();
    t.checkpoint({ step: 'started-new', startedNewAt: T0.toISOString() });
    writeUpdateRequest(t.dataDir, request({ attempt: NEXT }));
    expect(await runDockerUpdate(t.deps)).toBe('rolled_back');
    expect(t.prepares()).toBe(0);
    expect(t.result()!.attempt).toBe(ATTEMPT);
  });

  it('a second approval removes the first backup only once the new dump checks out, and the first started file does not count', async () => {
    const s = setup({ startsNew: false });
    mkdirSync(join(s.stateDir, `backup-${NEXT}`, 'db'), { recursive: true });
    writeFileSync(join(s.dataDir, 'update', `started-${NEXT}`), 'x');
    writeUpdateRequest(s.dataDir, request());
    expect(await runDockerUpdate(s.deps)).toBe('rolled_back');
    expect(readdirSync(s.stateDir).filter((n) => n.startsWith('backup-'))).toEqual([`backup-${ATTEMPT}`]);
    const u = setup({ failPg: (tool, args) => tool === 'pg_restore' && args[0] === '--list' });
    mkdirSync(join(u.stateDir, `backup-${NEXT}`), { recursive: true });
    writeUpdateRequest(u.dataDir, request());
    expect(await runDockerUpdate(u.deps)).toBe('failed');
    expect(existsSync(join(u.stateDir, `backup-${NEXT}`))).toBe(true);
  });
});

describe('resumeDockerUpdate (Codex #757, #759)', () => {
  it('with no checkpoint, or one marked done, there is nothing to resume', async () => {
    const s = setup();
    expect(await resumeDockerUpdate(s.deps)).toBe('none');
    s.checkpoint({ step: 'done' });
    expect(await resumeDockerUpdate(s.deps)).toBe('none');
  });

  it('stopped before the files were written: the old version starts again with a failed result, twice safely', async () => {
    for (const step of ['prepared', 'stopping', 'stopped', 'dumped']) {
      const s = setup();
      s.seedOld();
      s.checkpoint({ step });
      expect(await resumeDockerUpdate(s.deps)).toBe('failed');
      expect(await resumeDockerUpdate(s.deps)).toBe('none');
      expect(s.env()).toContain('OPENLDR_VERSION=0.1.15');
      expect(s.log.filter((l) => l.startsWith('compose up'))).toHaveLength(1);
      expect(s.result()).toMatchObject({ outcome: 'failed', error: 'The update was interrupted before OpenLDR 0.1.16 started. OpenLDR 0.1.15 was started again.' });
    }
  });

  it('files written but maybe not started: it starts the new services now and waits from now, not from before', async () => {
    const s = setup();
    writeFileSync(join(s.installDir, '.env'), ENV.replace('0.1.15', '0.1.16'));
    s.checkpoint({ step: 'files-written' });
    expect(await resumeDockerUpdate(s.deps)).toBe('applied');
    expect(s.log).toContain('compose up -d --pull never api studio web gateway keycloak');
    expect(s.clock() - T0.getTime()).toBeLessThan(600_000);
  });

  it('started-new with the started file there finishes, even with the request already cleared', async () => {
    const s = setup();
    s.checkpoint({ step: 'started-new', startedNewAt: T0.toISOString() });
    writeFileSync(join(s.dataDir, 'update', `started-${ATTEMPT}`), 'x');
    expect(await resumeDockerUpdate(s.deps)).toBe('applied');
    expect(s.step()).toBe('done');
    expect(s.log.filter((l) => l.startsWith('compose'))).toEqual([]);
  });

  it('started-new without the file waits only what is left of the 600 s, then rolls back', async () => {
    const s = setup({ startsNew: false });
    s.seedOld();
    s.checkpoint({ step: 'started-new', startedNewAt: new Date(T0.getTime() - 500_000).toISOString() });
    expect(await resumeDockerUpdate(s.deps)).toBe('rolled_back');
    expect(s.clock() - T0.getTime()).toBeLessThanOrEqual(110_000);
  });

  it('after the rollback result was written (and maybe settled by the old api), it starts the old version and finishes', async () => {
    for (const step of ['rb-result-written', 'rb-started-old']) {
      const s = setup();
      s.checkpoint({ step });
      expect(await resumeDockerUpdate(s.deps)).toBe('rolled_back');
      expect(s.step()).toBe('done');
      expect(s.result()).toBeNull();
    }
  });
});

describe('runDockerUpdate, Codex #780', () => {
  it('a MySQL or SQL Server warehouse, as the installer writes it, is refused before anything', async () => {
    for (const adapter of ['mysql', 'mssql']) {
      const env = ENV.replace('TARGET_STORE_ADAPTER=pg', `TARGET_STORE_ADAPTER=${adapter}`).replace(/TARGET_DATABASE_URL=.*\n/, '');
      const s = setup({ env });
      writeUpdateRequest(s.dataDir, request());
      expect(await runDockerUpdate(s.deps)).toBe('failed');
      expect(s.result()!.error).toMatch(/not on this server's own Postgres/);
      expect(s.prepares()).toBe(0);
    }
  });

  it('a new version whose start fails at once is rolled back, not retried, and the old one starts', async () => {
    const s = setup({ failNewUp: true });
    writeUpdateRequest(s.dataDir, request());
    expect(await runDockerUpdate(s.deps)).toBe('rolled_back');
    expect(s.result()!.error).toMatch(/could not be started.*container api exited \(1\).*0\.1\.15 was put back/);
    expect(s.env()).toContain('OPENLDR_VERSION=0.1.15');
    expect(s.step()).toBe('done');
  });

  it('an error before the first checkpoint is a failed result, with nothing stopped and the download gone', async () => {
    const s = setup({ sizesError: 'permission denied for database openldr' });
    writeUpdateRequest(s.dataDir, request());
    expect(await runDockerUpdate(s.deps)).toBe('failed');
    expect(s.result()).toMatchObject({ outcome: 'failed', from: '0.1.15' });
    expect(s.result()!.error).toContain('permission denied');
    expect(s.log.filter((l) => l.startsWith('compose'))).toEqual([]);
    expect(existsSync(join(s.stateDir, 'download'))).toBe(false);
  });

  it('a server on a moving tag cannot update itself, and the result names the version the api gave', async () => {
    const s = setup({ env: ENV.replace('OPENLDR_VERSION=0.1.15', 'OPENLDR_VERSION=latest') });
    writeUpdateRequest(s.dataDir, request());
    expect(await runDockerUpdate(s.deps)).toBe('failed');
    expect(s.result()).toMatchObject({ outcome: 'failed', from: '0.1.15' });
    expect(s.result()!.error).toMatch(/latest/);
    expect(s.prepares()).toBe(0);
  });

  it('the rollback puts back the exact images that ran, and removes a file the old install did not have', async () => {
    const s = setup({ startsNew: false, noRealm: true });
    writeUpdateRequest(s.dataDir, request());
    expect(await runDockerUpdate(s.deps)).toBe('rolled_back');
    expect(s.log).toContain(`docker tag ${imageId('api')} ghcr.io/x/openldr-api:0.1.15`);
    expect(s.log).toContain(`docker tag ${imageId('keycloak')} ghcr.io/x/openldr-keycloak:0.1.15`);
    expect(last(s.log, `docker tag ${imageId('api')}`)).toBeLessThan(last(s.log, 'compose up'));
    expect(existsSync(join(s.installDir, 'config', 'keycloak', 'openldr-realm.json'))).toBe(false);
  });
});

describe('runDockerUpdate, Codex #782', () => {
  it('an unreadable .env is a failed result, not a request left waiting', async () => {
    const s = setup();
    writeUpdateRequest(s.dataDir, request());
    rmSync(join(s.installDir, '.env'));
    mkdirSync(join(s.installDir, '.env'));
    expect(await runDockerUpdate(s.deps)).toBe('failed');
    expect(s.result()).toMatchObject({ outcome: 'failed', from: '0.1.15' });
    expect(s.prepares()).toBe(0);
  });

  it('an update asked from another version than the one installed is refused before anything stops', async () => {
    const s = setup();
    writeUpdateRequest(s.dataDir, request({ from: '0.1.14' }));
    expect(await runDockerUpdate(s.deps)).toBe('failed');
    expect(s.result()!.error).toMatch(/0\.1\.15.*0\.1\.14|0\.1\.14.*0\.1\.15/);
    expect(s.log.filter((l) => l.startsWith('compose'))).toEqual([]);
  });

  it('a service with no real image id is refused before anything stops', async () => {
    const s = setup({ images: (svc) => Object.fromEntries(svc.filter((n) => n !== 'web').map((n) => [n, imageId(n)])) });
    writeUpdateRequest(s.dataDir, request());
    expect(await runDockerUpdate(s.deps)).toBe('failed');
    expect(s.result()!.error).toMatch(/web/);
    expect(s.log.filter((l) => l.startsWith('compose'))).toEqual([]);
  });

  it('a rollback without its image record fails closed: left stopped, with a result saying so', async () => {
    const s = setup({ startsNew: false });
    s.checkpoint({ step: 'started-new', startedNewAt: new Date(T0.getTime() - 700_000).toISOString() });
    mkdirSync(join(s.stateDir, `backup-${ATTEMPT}`, 'old'), { recursive: true });
    writeFileSync(join(s.stateDir, `backup-${ATTEMPT}`, 'old', '.env'), ENV);
    writeFileSync(join(s.stateDir, `backup-${ATTEMPT}`, 'old', 'images.json'), '{ not json');
    expect(await resumeDockerUpdate(s.deps)).toBe('failed');
    expect(s.result()!.error).toMatch(/left stopped/);
    expect(s.log.filter((l) => l.startsWith('compose up'))).toEqual([]);
  });
});

// Codex #788: the helper hands over only to the updater image of an update that applied, by the
// digest it verified, never because .env names a newer version.
describe('flushing to disk (X2, 0.1.19 rerun)', () => {
  // A power cut after `files-written` left docker-compose.yml empty: it was overwritten in place
  // and never flushed. Layer proven: the order of flushes against the checkpoints, with fsync
  // faked. Not proven: that the disk keeps what fsync was told to keep; only a real power cut shows that.
  const flushed = (log: string[], path: string) => log.filter((l) => l.startsWith(`flush ${path} @`));

  it('flushes the backup before anything stops, and the new files before files-written is recorded', async () => {
    const s = setup();
    writeUpdateRequest(s.dataDir, request());
    expect(await runDockerUpdate(s.deps)).toBe('applied');
    const backup = `state/backup-${ATTEMPT}/old`;
    expect(flushed(s.log, `${backup}/docker-compose.yml`)).toHaveLength(1);
    expect(flushed(s.log, `${backup}/.env`)).toHaveLength(1);
    expect(last(s.log, `flush ${backup}/`)).toBeLessThan(first(s.log, 'compose stop'));
    // Written while the checkpoint still said `dumped`: a resume from there puts the backup back.
    expect(flushed(s.log, 'install/docker-compose.yml')).toEqual(['flush install/docker-compose.yml @dumped']);
    expect(flushed(s.log, 'install/.env')).toEqual(['flush install/.env @dumped']);
    expect(flushed(s.log, 'install')).toEqual(['flush install @dumped']);
    expect(flushed(s.log, 'install/config/keycloak')).toEqual(['flush install/config/keycloak @dumped']);
    expect(s.log.some((l) => l.startsWith(`flush state/backup-${ATTEMPT}/db/openldr.dump @`))).toBe(true);
  });

  it('flushes the restored files before rb-files-restored is recorded', async () => {
    const s = setup({ startsNew: false });
    writeUpdateRequest(s.dataDir, request());
    expect(await runDockerUpdate(s.deps)).toBe('rolled_back');
    expect(flushed(s.log, 'install/docker-compose.yml').at(-1)).toBe('flush install/docker-compose.yml @rb-stopped');
    expect(flushed(s.log, 'install/.env').at(-1)).toBe('flush install/.env @rb-stopped');
    expect(s.installed('docker-compose.yml')).toBe('old docker-compose.yml\n');
  });

  it('the real flush works on a file and on a folder', () => {
    const dir = mkdtempSync(join(tmpdir(), 'openldr-fsync-'));
    writeFileSync(join(dir, 'f'), 'x');
    expect(() => { fsyncPath(join(dir, 'f')); fsyncPath(dir); }).not.toThrow();
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('pendingHandOff', () => {
  it('after an update applied, names the new version and the verified updater digest, until the new helper runs', async () => {
    const s = setup();
    writeUpdateRequest(s.dataDir, request());
    expect(await runDockerUpdate(s.deps)).toBe('applied');
    expect(pendingHandOff(s.stateDir, '0.1.15')).toEqual({ version: '0.1.16', digest: `sha256:${'1'.repeat(64)}` });
    // The long-running helper is pinned to that digest in .env, so Compose never resolves a tag (Codex #790).
    expect(s.env()).toContain(`OPENLDR_UPDATER_IMAGE=ghcr.io/x/openldr-updater@sha256:${'1'.repeat(64)}`);
    expect(pendingHandOff(s.stateDir, '0.1.16')).toBeNull();
    expect(pendingHandOff(s.stateDir, '0.1.15')).toBeNull();
  });

  it('a .env edited by hand, a rollback, or a failed update hands over nothing', async () => {
    const edited = setup({ env: ENV.replace('0.1.15', '0.1.16') });
    expect(pendingHandOff(edited.stateDir, '0.1.15')).toBeNull();
    const rb = setup({ startsNew: false });
    writeUpdateRequest(rb.dataDir, request());
    expect(await runDockerUpdate(rb.deps)).toBe('rolled_back');
    expect(pendingHandOff(rb.stateDir, '0.1.15')).toBeNull();
    const failed = setup({ prepareError: 'not signed' });
    writeUpdateRequest(failed.dataDir, request());
    expect(await runDockerUpdate(failed.deps)).toBe('failed');
    expect(pendingHandOff(failed.stateDir, '0.1.15')).toBeNull();
  });
});

