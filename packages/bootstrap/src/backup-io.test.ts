import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createHash } from 'node:crypto';
import { createBackupIo, type ExecFileFn } from './backup-io';
import type { CopySide } from '@openldr/adapter-s3-bucket';

const CFG = {
  INTERNAL_DATABASE_URL: 'postgres://openldr:s3cret@postgres:5433/openldr',
} as never;

describe('backup io', () => {
  it("dumpDatabase runs pg_dump -Fc against the internal URL's host and port with the database name, the password only in PGPASSWORD", async () => {
    const calls: { file: string; args: string[]; env: NodeJS.ProcessEnv | undefined }[] = [];
    const execFile: ExecFileFn = async (file, args, opts) => { calls.push({ file, args, env: opts?.env }); return { stdout: '' }; };
    const io = createBackupIo(CFG, { execFile, bucket: null });
    await io.dumpDatabase('openldr_target', '/b/openldr_target.dump');
    expect(calls).toHaveLength(1);
    const c = calls[0]!;
    expect(c.file).toBe('pg_dump');
    expect(c.args).toEqual(['-Fc', '-h', 'postgres', '-p', '5433', '-U', 'openldr', '-d', 'openldr_target', '-f', '/b/openldr_target.dump']);
    expect(c.args.join(' ')).not.toContain('s3cret');
    expect(c.env?.PGPASSWORD).toBe('s3cret');
  });

  it('dumpGlobals runs pg_dumpall --globals-only into the file', async () => {
    const calls: string[][] = [];
    const execFile: ExecFileFn = async (_f, args) => { calls.push(args); return { stdout: '' }; };
    await createBackupIo(CFG, { execFile, bucket: null }).dumpGlobals('/b/globals.sql');
    expect(calls[0]).toEqual(['--globals-only', '-h', 'postgres', '-p', '5433', '-U', 'openldr', '-f', '/b/globals.sql']);
  });

  it('listDatabases reads the non-template database names with psql', async () => {
    const execFile: ExecFileFn = async (file, args) => {
      expect(file).toBe('psql');
      expect(args).toContain('postgres');
      return { stdout: 'openldr\nopenldr_target\n' };
    };
    expect(await createBackupIo(CFG, { execFile, bucket: null }).listDatabases()).toEqual(['openldr', 'openldr_target']);
  });

  it('copyBucket streams each object and reports its sha256', async () => {
    const objs: Record<string, string> = { 'reports/a.pdf': 'pdf-bytes', 'b.txt': 'hello' };
    const side: CopySide = {
      async *list() { for (const [key, v] of Object.entries(objs)) yield { key, size: v.length }; },
      sizeOf: async () => null,
      read: async (key) => ({ body: Readable.from([Buffer.from(objs[key]!)]) }),
      write: async () => {},
    };
    const dir = mkdtempSync(join(tmpdir(), 'bucket-'));
    const out = [];
    for await (const o of createBackupIo(CFG, { execFile: async () => ({ stdout: '' }), bucket: side }).copyBucket(dir)) out.push(o);
    expect(out).toEqual([
      { key: 'reports/a.pdf', size: 9, sha256: createHash('sha256').update('pdf-bytes').digest('hex') },
      { key: 'b.txt', size: 5, sha256: createHash('sha256').update('hello').digest('hex') },
    ]);
    expect(readFileSync(join(dir, 'reports/a.pdf'), 'utf8')).toBe('pdf-bytes');
  });

  it('copyBucket refuses an object key that would leave the storage folder', async () => {
    const side: CopySide = {
      async *list() { yield { key: '../escape', size: 1 }; },
      sizeOf: async () => null,
      read: async () => ({ body: Readable.from([Buffer.from('x')]) }),
      write: async () => {},
    };
    const dir = mkdtempSync(join(tmpdir(), 'bucket-'));
    const iter = createBackupIo(CFG, { execFile: async () => ({ stdout: '' }), bucket: side }).copyBucket(dir);
    await expect((async () => { for await (const _ of iter) { /* drain */ } })()).rejects.toThrow('object key ../escape leaves the storage folder');
  });
});
