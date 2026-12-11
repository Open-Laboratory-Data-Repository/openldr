// Puts a backup's stored files back into the bucket (design 2026-12-11-openldr-backup). The installer
// runs it once in a throwaway api container during `install.sh --restore`, with the extracted backup
// mounted at /restore:  node /app/dist/restore-objects.js
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createS3CopySide, type CopySide } from '@openldr/adapter-s3-bucket';

async function sha256Of(path: string): Promise<string> {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(path)) h.update(chunk as Buffer);
  return h.digest('hex');
}

/** Waits until the bucket answers a list, up to about a minute: Garage makes its default bucket
 *  just after it starts. */
async function waitForBucket(target: CopySide, waitMs: number): Promise<void> {
  for (let tries = 0; ; tries++) {
    try {
      for await (const _ of target.list()) break;
      return;
    } catch (err) {
      if (tries >= 30) throw err;
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
}

/** Reads storage.txt (key, size, sha256 per line) and writes each file under storage/ into the
 *  bucket. Each file is checked against its sha256 before it is written; the first mismatch stops. */
export async function restoreObjects(o: { dir: string; target: CopySide; waitMs?: number }): Promise<{ written: number }> {
  const base = resolve(o.dir, 'storage');
  const lines = (await readFile(resolve(o.dir, 'storage.txt'), 'utf8')).split('\n').filter((l) => l.trim());
  await waitForBucket(o.target, o.waitMs ?? 2000);
  let written = 0;
  for (const line of lines) {
    const [key, , sha] = line.split('\t');
    if (!key || !sha) throw new Error(`storage.txt has a line it cannot read: ${line}`);
    const path = resolve(base, key);
    if (!path.startsWith(base + sep)) throw new Error(`object key ${key} leaves the storage folder`);
    if ((await sha256Of(path)) !== sha) throw new Error(`${key} does not match its sha256 in storage.txt`);
    await o.target.write(key, createReadStream(path));
    written++;
  }
  return { written };
}

async function main(): Promise<void> {
  const env = process.env;
  for (const k of ['S3_ENDPOINT', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'] as const) {
    if (!env[k]) throw new Error(`${k} is not set`);
  }
  const target = createS3CopySide({
    endpoint: env.S3_ENDPOINT!, region: env.S3_REGION || 'us-east-1', accessKeyId: env.S3_ACCESS_KEY_ID!,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY!, bucket: env.S3_BUCKET || 'openldr', forcePathStyle: env.S3_FORCE_PATH_STYLE !== 'false',
  });
  const { written } = await restoreObjects({ dir: process.argv[2] ?? '/restore', target });
  process.stdout.write(`restored ${written} stored files\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    process.stderr.write(`restore of stored files failed: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
