import { execFile } from 'node:child_process';
import { chmodSync, chownSync, mkdirSync, readFileSync, statfsSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { prepareDockerUpdate, writeHelperHeartbeat, type FileOwner } from '@openldr/self-update';
import { resumeDockerUpdate, runDockerUpdate, type DockerUpdateDeps } from './docker-update';
import { startHelper } from './helper';

// Central management slice 5: the `updater` container's entry. It wires the update and the loop to
// the real Docker, Compose and PostgreSQL tools in this image. `main.js handoff` is the one-off
// container the old helper starts from the new image, to replace itself (see handOff below).

const run = promisify(execFile);
const DATA_DIR = '/var/lib/openldr';
const STATE_DIR = '/var/lib/openldr-updater';
/** The api's user (apps/server/Dockerfile: useradd --uid 10001). */
const API_USER: FileOwner = { uid: 10001, gid: 0 };
const MAX_BUFFER = 64 * 1024 * 1024;

const installDir = process.env.OPENLDR_INSTALL_DIR ?? '';
const registry = process.env.OPENLDR_REGISTRY || 'ghcr.io/open-laboratory-data-repository';
/** This helper's own version, set when the image is built (APP_VERSION in build-and-push.sh). */
const ownVersion = process.env.OPENLDR_UPDATER_VERSION ?? '0.0.0';

const log = (line: string): void => console.log(`${new Date().toISOString()} ${line}`);

function envValue(key: string): string | null {
  for (const line of readFileSync(join(installDir, '.env'), 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.replace(/\r$/, ''));
    if (m && m[1] === key) return m[2]!.replace(/^"(.*)"$/, '$1');
  }
  return null;
}

const compose = async (args: string[]): Promise<void> => {
  await run('docker', ['compose', '--project-directory', installDir, ...args], { maxBuffer: MAX_BUFFER });
};

/** Postgres tools reach the bundled `postgres` service as the role in INTERNAL_DATABASE_URL. */
function pgEnv(): NodeJS.ProcessEnv {
  const url = new URL(envValue('INTERNAL_DATABASE_URL') ?? '');
  return { ...process.env, PGHOST: 'postgres', PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password) };
}

function deps(): DockerUpdateDeps {
  return {
    installDir,
    stateDir: STATE_DIR,
    dataDir: DATA_DIR,
    registry,
    compose,
    docker: async (args) => { await run('docker', args, { maxBuffer: MAX_BUFFER }); },
    pg: async (tool, args) => { await run(tool, args, { env: pgEnv(), maxBuffer: MAX_BUFFER }); },
    freeBytes: (dir) => {
      const s = statfsSync(dir);
      return s.bavail * s.bsize;
    },
    dbSizes: async (dbs) => {
      const list = dbs.map((d) => `'${d.replace(/'/g, "''")}'`).join(',');
      const { stdout } = await run('psql', ['-At', '-d', 'postgres', '-c', `select coalesce(sum(pg_database_size(datname)), 0) from pg_database where datname in (${list})`], { env: pgEnv() });
      return Number(stdout.trim()) || 0;
    },
    serviceImages: async (svc) => {
      const out: Record<string, string> = {};
      for (const s of svc) {
        const { stdout: id } = await run('docker', ['compose', '--project-directory', installDir, 'ps', '-q', s]);
        const container = id.trim().split('\n')[0];
        if (!container) continue;
        const { stdout: image } = await run('docker', ['inspect', '--format', '{{.Image}}', container]);
        out[s] = image.trim();
      }
      return out;
    },
    oldApiHealthy: async () => {
      try {
        const res = await fetch('http://api:3000/health', { signal: AbortSignal.timeout(5_000) });
        return res.ok;
      } catch {
        return false;
      }
    },
    prepare: (input) => prepareDockerUpdate(input),
    owner: API_USER,
    now: () => new Date(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    log,
  };
}

/** -1, 0 or 1 for two X.Y.Z versions; 0 when either is not one. */
function compare(a: string, b: string): number {
  const x = /^(\d+)\.(\d+)\.(\d+)$/.exec(a);
  const y = /^(\d+)\.(\d+)\.(\d+)$/.exec(b);
  if (!x || !y) return 0;
  for (let i = 1; i <= 3; i++) if (Number(x[i]) !== Number(y[i])) return Number(x[i]) < Number(y[i]) ? -1 : 1;
  return 0;
}

async function main(): Promise<void> {
  if (!installDir) throw new Error('OPENLDR_INSTALL_DIR is not set, so the helper does not know the install folder.');
  if (process.argv[2] === 'handoff') {
    // Run from the new image by the old helper: replace the `updater` container, then end.
    await compose(['up', '-d', '--no-deps', 'updater']);
    return;
  }
  const d = deps();
  startHelper({
    prepareVolume: () => {
      // The volume is made by Docker as root. The api (uid 10001) must create and remove its files
      // there (amendment G).
      const dir = join(DATA_DIR, 'update');
      mkdirSync(dir, { recursive: true });
      chownSync(dir, API_USER.uid, API_USER.gid);
      chmodSync(dir, 0o770);
      mkdirSync(STATE_DIR, { recursive: true });
      chmodSync(STATE_DIR, 0o700);
    },
    heartbeat: () => writeHelperHeartbeat(DATA_DIR, { version: ownVersion, at: new Date().toISOString() }, API_USER),
    resume: () => resumeDockerUpdate(d),
    update: () => runDockerUpdate(d),
    needsHandOff: () => compare(ownVersion, envValue('OPENLDR_VERSION') ?? '') < 0,
    handOff: async () => {
      const version = envValue('OPENLDR_VERSION') ?? '';
      log(`helper ${ownVersion}: handing over to the helper of ${version}`);
      await run('docker', [
        'run', '--rm', '-d',
        '-v', '/var/run/docker.sock:/var/run/docker.sock',
        '-v', `${installDir}:${installDir}`,
        '-e', `OPENLDR_INSTALL_DIR=${installDir}`,
        `${registry}/openldr-updater:${version}`, 'node', '/app/main.js', 'handoff',
      ]);
    },
    log,
  });
}

main().catch((e: unknown) => {
  log(`helper: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
