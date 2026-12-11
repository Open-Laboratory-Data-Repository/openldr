import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import type { CopySide } from '@openldr/adapter-s3-bucket';
import { restoreObjects } from './restore-objects';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

function backup(files: Record<string, string>, listed: Record<string, string> = files) {
  const dir = mkdtempSync(join(tmpdir(), 'restore-'));
  for (const [k, v] of Object.entries(files)) {
    mkdirSync(join(dir, 'storage', k, '..'), { recursive: true });
    writeFileSync(join(dir, 'storage', k), v);
  }
  writeFileSync(join(dir, 'storage.txt'), Object.entries(listed).map(([k, v]) => `${k}\t${v.length}\t${sha(v)}\n`).join(''));
  return dir;
}

function bucket(o: { failFirstLists?: number } = {}) {
  const written = new Map<string, string>();
  let lists = 0;
  const side: CopySide = {
    async *list() { if (lists++ < (o.failFirstLists ?? 0)) throw new Error('bucket not ready'); },
    sizeOf: async () => null,
    read: async () => { throw new Error('no'); },
    write: async (key: string, body: Readable) => {
      const chunks: Buffer[] = [];
      for await (const c of body) chunks.push(Buffer.from(c));
      written.set(key, Buffer.concat(chunks).toString());
    },
  };
  return { side, written };
}

describe('restoreObjects', () => {
  it('writes every listed file into the bucket under its key', async () => {
    const dir = backup({ 'reports/a.pdf': 'pdf', 'b.txt': 'hello' });
    const { side, written } = bucket();
    expect(await restoreObjects({ dir, target: side, waitMs: 0 })).toEqual({ written: 2 });
    expect(Object.fromEntries(written)).toEqual({ 'reports/a.pdf': 'pdf', 'b.txt': 'hello' });
  });

  it('a sha mismatch stops with the key and writes nothing after it', async () => {
    const dir = backup({ 'a.txt': 'one', 'b.txt': 'CHANGED', 'c.txt': 'three' }, { 'a.txt': 'one', 'b.txt': 'two', 'c.txt': 'three' });
    const { side, written } = bucket();
    await expect(restoreObjects({ dir, target: side, waitMs: 0 })).rejects.toThrow('b.txt does not match its sha256 in storage.txt');
    expect([...written.keys()]).toEqual(['a.txt']);
  });

  it('refuses a key that would leave the storage folder', async () => {
    const dir = backup({}, {});
    writeFileSync(join(dir, 'storage.txt'), `../x\t1\t${sha('x')}\n`);
    await expect(restoreObjects({ dir, target: bucket().side, waitMs: 0 })).rejects.toThrow('object key ../x leaves the storage folder');
  });

  it('waits for a bucket that is not ready yet', async () => {
    const dir = backup({ 'a.txt': 'one' });
    const { side, written } = bucket({ failFirstLists: 2 });
    expect(await restoreObjects({ dir, target: side, waitMs: 1 })).toEqual({ written: 1 });
    expect(written.get('a.txt')).toBe('one');
  });
});
