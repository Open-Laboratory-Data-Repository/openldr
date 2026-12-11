// The real BackupIo: pg_dump and psql from the api image, the bucket over S3, and the two mounts.
// Design docs/superpowers/specs/2026-12-11-openldr-backup-design.md.
import { execFile as nodeExecFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { cp, mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { createS3CopySide, type CopySide } from '@openldr/adapter-s3-bucket';
import type { Config } from '@openldr/config';
import type { BackupIo } from './backups';

export type ExecFileFn = (file: string, args: string[], opts?: { env?: NodeJS.ProcessEnv; maxBuffer?: number }) => Promise<{ stdout: string }>;

export const MOUNTED_ENV = '/etc/openldr/install.env';
export const TRUST_DIR = '/etc/openldr/trust';

const run: ExecFileFn = async (file, args, opts) => {
  const r = await promisify(nodeExecFile)(file, args, { ...opts, encoding: 'utf8' });
  return { stdout: String(r.stdout) };
};

function bucketFromConfig(cfg: Config): CopySide | null {
  if (!cfg.S3_ENDPOINT || !cfg.S3_ACCESS_KEY_ID || !cfg.S3_SECRET_ACCESS_KEY || !cfg.S3_BUCKET) return null;
  return createS3CopySide({
    endpoint: cfg.S3_ENDPOINT, region: cfg.S3_REGION, accessKeyId: cfg.S3_ACCESS_KEY_ID,
    secretAccessKey: cfg.S3_SECRET_ACCESS_KEY, bucket: cfg.S3_BUCKET, forcePathStyle: cfg.S3_FORCE_PATH_STYLE,
  });
}

export function createBackupIo(
  cfg: Config,
  deps: { execFile?: ExecFileFn; bucket?: CopySide | null; mountedEnv?: string; trustDir?: string } = {},
): BackupIo {
  const execFile = deps.execFile ?? run;
  const bucket = deps.bucket === undefined ? bucketFromConfig(cfg) : deps.bucket;
  const url = new URL(cfg.INTERNAL_DATABASE_URL);
  const conn = ['-h', url.hostname, '-p', url.port || '5432', '-U', decodeURIComponent(url.username)];
  // The password goes in the child's environment only, never on its command line, where ps shows it.
  const env = { ...process.env, PGPASSWORD: decodeURIComponent(url.password) };
  const big = 64 * 1024 * 1024;

  return {
    async listDatabases() {
      const { stdout } = await execFile('psql', [...conn, '-d', 'postgres', '-At', '-c', 'select datname from pg_database where not datistemplate order by 1'], { env, maxBuffer: big });
      return stdout.split('\n').map((l) => l.trim()).filter(Boolean);
    },
    async dumpGlobals(to) {
      await execFile('pg_dumpall', ['--globals-only', ...conn, '-f', to], { env, maxBuffer: big });
    },
    async dumpDatabase(name, to) {
      await execFile('pg_dump', ['-Fc', ...conn, '-d', name, '-f', to], { env, maxBuffer: big });
    },
    async *copyBucket(toDir) {
      if (!bucket) throw new Error('object storage is not configured (S3_ENDPOINT, S3_BUCKET and its keys)');
      const base = resolve(toDir);
      for await (const o of bucket.list()) {
        const dest = resolve(base, o.key);
        if (!dest.startsWith(base + sep)) throw new Error(`object key ${o.key} leaves the storage folder`);
        await mkdir(dirname(dest), { recursive: true });
        const hash = createHash('sha256');
        let size = 0;
        const { body } = await bucket.read(o.key);
        await pipeline(
          body,
          new Transform({ transform(chunk: Buffer, _e, cb) { hash.update(chunk); size += chunk.length; cb(null, chunk); } }),
          createWriteStream(dest, { mode: 0o600 }),
        );
        yield { key: o.key, size, sha256: hash.digest('hex') };
      }
    },
    readMountedEnv: () => readFile(deps.mountedEnv ?? MOUNTED_ENV, 'utf8'),
    async copyTrust(toDir) {
      await mkdir(toDir, { recursive: true });
      await cp(deps.trustDir ?? TRUST_DIR, toDir, { recursive: true });
    },
    version: () => process.env.APP_VERSION || 'unknown',
  };
}
