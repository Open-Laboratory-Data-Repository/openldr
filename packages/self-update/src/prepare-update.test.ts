import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, type Server } from 'node:http';
import { gzipSync } from 'node:zlib';
import { generateKeyPairSync, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { signReleaseSums } from '@openldr/core/release-signature';
import { archiveName, checkArchiveEntries, desktopLayout, releaseMarkerPath, releaseMarkerText } from '@openldr/release/desktop-pack';
import { prepareUpdate } from './prepare-update';

const SYSTEM = 'linux-x64' as const;
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const KEY = Buffer.from(publicKey.export({ type: 'spki', format: 'der' })).toString('base64');
const OTHER = Buffer.from(generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' })).toString('base64');
const PRIV = new Uint8Array(privateKey.export({ type: 'pkcs8', format: 'der' }));

/** A linux-x64 release tree the real archive check accepts: empty files at every required path. */
function releaseTree(dir: string, version: string, marker: string | null): void {
  const root = desktopLayout(SYSTEM).root;
  const made = new Set<string>([`${root}/`]);
  const touch = (rel: string) => { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), ''); made.add(rel); };
  touch(`${desktopLayout(SYSTEM).appDir}/apps/standalone/fixtures/fhir/R4.valuesets.json.gz`);
  for (let i = 0; i < 40; i++) {
    const missing = checkArchiveEntries(SYSTEM, [...made]).filter((p) => p.startsWith('Missing: ') && !p.includes('nothing under')).map((p) => p.slice(9));
    if (missing.length === 0) break;
    for (const m of missing) if (m !== releaseMarkerPath(SYSTEM)) touch(m);
    if (missing.every((m) => m === releaseMarkerPath(SYSTEM))) break;
  }
  if (marker !== null) { mkdirSync(dirname(join(dir, releaseMarkerPath(SYSTEM))), { recursive: true }); writeFileSync(join(dir, releaseMarkerPath(SYSTEM)), marker); }
  writeFileSync(join(dir, desktopLayout(SYSTEM).appDir, 'package.json'), JSON.stringify({ version }));
}

interface Published { files: Map<string, Buffer> }
const releases = new Map<string, Published>();

function publish(version: string, o: { marker?: string | null; sig?: 'good' | 'none' | 'bad' | 'other-key'; corrupt?: boolean } = {}): void {
  const work = mkdtempSync(join(tmpdir(), 'openldr-rel-'));
  releaseTree(work, version, o.marker === undefined ? releaseMarkerText(version, SYSTEM) : o.marker);
  const name = archiveName(version, SYSTEM);
  execFileSync('tar', ['-czf', join(work, name), '-C', work, desktopLayout(SYSTEM).root]);
  let archive = readFileSync(join(work, name));
  const sums = Buffer.from(`${createHash('sha256').update(archive).digest('hex')}  ${name}\n`);
  if (o.corrupt) { archive = Buffer.from(archive); archive[archive.length - 10] ^= 0xff; }
  const files = new Map<string, Buffer>([['SHA256SUMS', sums], [name, archive]]);
  const sig = o.sig ?? 'good';
  if (sig === 'good') files.set('SHA256SUMS.sig', Buffer.from(signReleaseSums(sums, PRIV)));
  if (sig === 'bad') files.set('SHA256SUMS.sig', Buffer.from(signReleaseSums(Buffer.from('other'), PRIV)));
  if (sig === 'other-key') {
    const k = new Uint8Array(generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'der' }));
    files.set('SHA256SUMS.sig', Buffer.from(signReleaseSums(sums, k)));
  }
  releases.set(version, { files });
}

let server: Server;
let base = '';
let cutShort = false;
let gzipped = false;
beforeAll(async () => {
  server = createServer((req, res) => {
    const m = /^\/v([^/]+)\/(.+)$/.exec(req.url ?? '');
    const file = m ? releases.get(m[1]!)?.files.get(m[2]!) : undefined;
    if (!file) { res.writeHead(404).end(); return; }
    if (cutShort && m![2]!.endsWith('.tar.gz')) {
      res.writeHead(200, { 'content-length': String(file.length) });
      res.write(file.subarray(0, Math.floor(file.length / 2)));
      res.destroy();
      return;
    }
    if (gzipped) {
      // A mirror that compresses: Content-Length is the encoded size, fetch hands back the decoded bytes.
      const body = gzipSync(file);
      res.writeHead(200, { 'content-encoding': 'gzip', 'content-length': String(body.length) }).end(body);
      return;
    }
    res.writeHead(200, { 'content-length': String(file.length) }).end(file);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

function install(): { installRoot: string; workDir: string } {
  const top = mkdtempSync(join(tmpdir(), 'openldr-install-'));
  const installRoot = join(top, 'openldr-desktop');
  mkdirSync(installRoot);
  writeFileSync(join(installRoot, 'old-version'), '0.1.15');
  return { installRoot, workDir: join(top, 'work') };
}
const run = (version: string, at: ReturnType<typeof install>, keys = [KEY]) =>
  prepareUpdate({ version, system: SYSTEM, installRoot: at.installRoot, workDir: at.workDir, base, keys });
/** Nothing new beside the install, nothing left in the work folder, the old copy untouched. */
function untouched(at: ReturnType<typeof install>): void {
  expect(existsSync(`${at.installRoot}.new`)).toBe(false);
  // The live check found an empty work folder left beside the install: it goes too.
  expect(existsSync(at.workDir)).toBe(false);
  expect(readFileSync(join(at.installRoot, 'old-version'), 'utf8')).toBe('0.1.15');
}

describe('prepareUpdate', () => {
  it('a good release unpacks beside the install, and the install is untouched', async () => {
    publish('0.1.16');
    const at = install();
    const out = await run('0.1.16', at);
    expect(out.newRoot).toBe(`${at.installRoot}.new`);
    expect(JSON.parse(readFileSync(join(out.newRoot, '..', `${'openldr-desktop.new'}`, 'resources', 'openldr-release.json'), 'utf8'))).toEqual({ version: '0.1.16', system: SYSTEM });
    expect(readFileSync(join(at.installRoot, 'old-version'), 'utf8')).toBe('0.1.15');
    expect(existsSync(at.workDir)).toBe(false);
  });

  // Codex Task 6 finding: Content-Length counts encoded bytes; only an unencoded body is compared.
  it('a mirror that sends the files gzip-encoded still works', async () => {
    publish('0.1.17');
    const at = install();
    gzipped = true;
    try {
      const out = await run('0.1.17', at);
      expect(existsSync(out.newRoot)).toBe(true);
    } finally {
      gzipped = false;
    }
  });

  it("another run's file in the work folder stays, and so does the folder (Codex #749)", async () => {
    publish('0.1.16');
    const at = install();
    mkdirSync(at.workDir, { recursive: true });
    writeFileSync(join(at.workDir, 'other-run'), 'x');
    await run('0.1.16', at);
    expect(readdirSync(at.workDir)).toEqual(['other-run']);
  });

  it('an earlier .new from a failed run is replaced', async () => {
    publish('0.1.16');
    const at = install();
    mkdirSync(`${at.installRoot}.new`);
    writeFileSync(join(`${at.installRoot}.new`, 'stale'), 'x');
    const out = await run('0.1.16', at);
    expect(existsSync(join(out.newRoot, 'stale'))).toBe(false);
  });

  const refusals: Array<[string, () => void, RegExp, string[]?]> = [
    ['a missing signature', () => publish('0.2.1', { sig: 'none' }), /SHA256SUMS.sig/],
    ['a wrong signature', () => publish('0.2.2', { sig: 'bad' }), /not signed by a key this install trusts/],
    ['a key not in the list', () => publish('0.2.3', { sig: 'other-key' }), /not signed by a key this install trusts/],
    ['a changed byte in the archive', () => publish('0.2.4', { corrupt: true }), /does not match SHA256SUMS/],
    ['an archive with no marker', () => publish('0.2.5', { marker: null }), /openldr-release.json/],
    ['a marker naming another version', () => publish('0.2.6', { marker: releaseMarkerText('0.2.9', SYSTEM) }), /names 0.2.9, not 0.2.6/],
  ];
  for (const [what, make, message] of refusals) {
    it(`refuses ${what}, and leaves nothing behind`, async () => {
      make();
      const version = [...releases.keys()].at(-1)!;
      const at = install();
      await expect(run(version, at)).rejects.toThrow(message);
      untouched(at);
    });
  }

  it('refuses a good release when the install trusts no key at all', async () => {
    publish('0.2.7');
    const at = install();
    await expect(run('0.2.7', at, [])).rejects.toThrow(/not signed by a key this install trusts/);
    await expect(run('0.2.7', at, [OTHER])).rejects.toThrow(/not signed by a key this install trusts/);
    untouched(at);
  });

  it('a version that is not published, and a download cut short, both fail cleanly', async () => {
    const at = install();
    await expect(run('9.9.9', at)).rejects.toThrow(/could not download/i);
    untouched(at);
    publish('0.2.8');
    cutShort = true;
    try {
      await expect(run('0.2.8', at)).rejects.toThrow();
    } finally {
      cutShort = false;
    }
    untouched(at);
  });
});
