import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createServer, type Server } from 'node:http';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signReleaseSums } from '@openldr/core/release-signature';
import { IMAGE_NAMES } from '@openldr/release';
import { imagesListText, INSTALL_FILES, type ImagesList } from '@openldr/release/images-list';
import { prepareDockerUpdate, writeHelperHeartbeat, writeHelperResult } from './prepare-docker-update';

// Central management slice 5: the helper fetches and checks a Docker release before anything stops.

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const KEY = Buffer.from(publicKey.export({ type: 'spki', format: 'der' })).toString('base64');
const PRIV = new Uint8Array(privateKey.export({ type: 'pkcs8', format: 'der' }));
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const ATTEMPT = '7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e';

const releases = new Map<string, Map<string, Buffer>>();
let requests: string[] = [];

function publish(version: string, o: { sig?: 'good' | 'other-key'; changeFile?: string; manual?: string; listVersion?: string; extraLine?: string } = {}): void {
  const files = new Map<string, Buffer>();
  for (const f of INSTALL_FILES) files.set(f.asset, Buffer.from(`${f.asset} for ${version}\n`));
  const list: ImagesList = {
    version: o.listVersion ?? version,
    images: IMAGE_NAMES.map((name, i) => ({ name, digest: `sha256:${String(i).repeat(64)}` })),
    files: INSTALL_FILES.map((f) => ({ asset: f.asset, sha256: sha(files.get(f.asset)!) })),
    manual: o.manual ?? null,
  };
  const text = Buffer.from(`${imagesListText(list)}${o.extraLine ?? ''}`);
  if (o.changeFile) files.set(o.changeFile, Buffer.from('changed after signing\n'));
  const key = o.sig === 'other-key' ? new Uint8Array(generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'der' })) : PRIV;
  files.set('IMAGES', text);
  files.set('IMAGES.sig', Buffer.from(signReleaseSums(text, key)));
  releases.set(version, files);
}

let server: Server;
let base = '';
beforeAll(async () => {
  server = createServer((req, res) => {
    requests.push(req.url ?? '');
    const m = /^\/v([^/]+)\/(.+)$/.exec(req.url ?? '');
    const file = m ? releases.get(m[1]!)?.get(m[2]!) : undefined;
    if (!file) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-length': String(file.length) }).end(file);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));
beforeEach(() => { requests = []; });

const work = () => mkdtempSync(join(tmpdir(), 'openldr-docker-prepare-'));
const run = (version: string, running = '0.1.15') => prepareDockerUpdate({ version, running, workDir: work(), base, keys: [KEY] });

describe('prepareDockerUpdate', () => {
  it('a good release: the list is read and every install file is downloaded and checked', async () => {
    publish('0.1.16');
    const out = await run('0.1.16');
    expect(out.list.version).toBe('0.1.16');
    expect(out.list.images.map((i) => i.name)).toEqual([...IMAGE_NAMES].sort());
    for (const f of INSTALL_FILES) expect(readFileSync(join(out.filesDir, f.asset), 'utf8')).toBe(`${f.asset} for 0.1.16\n`);
  });

  it('refuses a release signed with a key this install does not trust', async () => {
    publish('0.1.17', { sig: 'other-key' });
    await expect(run('0.1.17')).rejects.toThrow(/not signed by a key this install trusts/);
  });

  it('refuses an install file changed after IMAGES was signed', async () => {
    publish('0.1.18', { changeFile: 'garage.toml' });
    await expect(run('0.1.18')).rejects.toThrow(/garage\.toml does not match IMAGES/);
  });

  it('refuses a release marked manual, with its reason as the message', async () => {
    publish('0.1.19', { manual: 'Add GARAGE_ADMIN_TOKEN to .env first, as the upgrading guide says.' });
    await expect(run('0.1.19')).rejects.toThrow('This release needs a hand step: Add GARAGE_ADMIN_TOKEN to .env first, as the upgrading guide says.');
  });

  it('refuses IMAGES for another version than the one asked for', async () => {
    publish('0.1.20', { listVersion: '0.1.21' });
    await expect(run('0.1.20')).rejects.toThrow(/is for 0\.1\.21, not 0\.1\.20/);
  });

  it('refuses a signed list naming a file outside the allowed set (Review Focus 2)', async () => {
    publish('0.1.22', { extraLine: `file ../.env ${'a'.repeat(64)}\n` });
    await expect(run('0.1.22')).rejects.toThrow(/does not know/);
  });

  it('a refused release leaves no staging folder, and keeps other files in the work folder (Codex #774)', async () => {
    publish('0.1.23', { changeFile: 'garage.toml' });
    const w = work();
    writeFileSync(join(w, 'other-run'), 'x');
    await expect(prepareDockerUpdate({ version: '0.1.23', running: '0.1.15', workDir: w, base, keys: [KEY] })).rejects.toThrow(/does not match/);
    expect(readdirSync(w)).toEqual(['other-run']);
  });

  it('an empty OPENLDR_UPDATE_BASE, as the overlay passes when it is unset, means the default address (Codex #788)', async () => {
    const urls: string[] = [];
    const saved = process.env.OPENLDR_UPDATE_BASE;
    process.env.OPENLDR_UPDATE_BASE = '';
    try {
      await prepareDockerUpdate({ version: '0.1.16', running: '0.1.15', workDir: work(), keys: [KEY], fetch: (async (u: string) => { urls.push(u); return new Response(null, { status: 404 }); }) as typeof fetch }).catch(() => undefined);
    } finally {
      if (saved === undefined) delete process.env.OPENLDR_UPDATE_BASE;
      else process.env.OPENLDR_UPDATE_BASE = saved;
    }
    expect(urls[0]).toBe('https://github.com/Open-Laboratory-Data-Repository/openldr/releases/download/v0.1.16/IMAGES');
  });

  it('refuses a bad, older or same version before any download (Review Focus 1)', async () => {
    for (const [v, re] of [['../0.1.16', /not a version/], ['1234567890.0.0', /not a version/], ['0.1.14', /older/], ['0.1.15', /already runs/]] as const) {
      await expect(run(v)).rejects.toThrow(re);
    }
    expect(requests).toEqual([]);
  });
});

describe('the helper\'s files in the shared update folder', () => {
  const dataDir = () => mkdtempSync(join(tmpdir(), 'openldr-docker-data-'));

  it('writes the result and the heartbeat readable by the api user (mode 0644)', () => {
    const d = dataDir();
    writeHelperResult(d, { attempt: ATTEMPT, version: '0.1.16', from: '0.1.15', outcome: 'failed', error: 'why', at: '2026-11-30T18:00:00.000Z' });
    writeHelperHeartbeat(d, { version: '0.1.15', at: '2026-11-30T18:00:00.000Z' });
    expect(JSON.parse(readFileSync(join(d, 'update', 'result.json'), 'utf8'))).toMatchObject({ attempt: ATTEMPT, outcome: 'failed', error: 'why' });
    expect(JSON.parse(readFileSync(join(d, 'update', 'updater.json'), 'utf8'))).toEqual({ version: '0.1.15', at: '2026-11-30T18:00:00.000Z' });
    expect(statSync(join(d, 'update', 'result.json')).mode & 0o777).toBe(0o644);
    expect(statSync(join(d, 'update', 'updater.json')).mode & 0o777).toBe(0o644);
  });

  it('never follows a link the api planted at the result path, and clips the error to 2000 characters (Codex #774)', () => {
    const d = dataDir();
    const outside = join(mkdtempSync(join(tmpdir(), 'openldr-outside-')), 'precious');
    writeFileSync(outside, 'keep me');
    mkdirSync(join(d, 'update'), { recursive: true });
    symlinkSync(outside, join(d, 'update', 'result.json'));
    writeHelperResult(d, { attempt: ATTEMPT, version: '0.1.16', from: '0.1.15', outcome: 'failed', error: 'x'.repeat(5000), at: '2026-11-30T18:00:00.000Z' });
    expect(readFileSync(outside, 'utf8')).toBe('keep me');
    expect(lstatSync(join(d, 'update', 'result.json')).isSymbolicLink()).toBe(false);
    expect(JSON.parse(readFileSync(join(d, 'update', 'result.json'), 'utf8')).error).toHaveLength(2000);
    expect(readdirSync(join(d, 'update')).filter((n) => n.endsWith('.tmp'))).toEqual([]);
    expect(existsSync(outside)).toBe(true);
  });

  it('a publication that fails leaves no temporary file, keeps what was there, and throws its error (Codex #776)', () => {
    const d = dataDir();
    mkdirSync(join(d, 'update', 'result.json', 'blocker'), { recursive: true });
    writeFileSync(join(d, 'update', 'other'), 'keep');
    expect(() => writeHelperResult(d, { attempt: ATTEMPT, version: '0.1.16', from: '0.1.15', outcome: 'failed', error: 'why', at: '2026-11-30T18:00:00.000Z' })).toThrow();
    expect(readdirSync(join(d, 'update')).sort()).toEqual(['other', 'result.json']);
    expect(readFileSync(join(d, 'update', 'other'), 'utf8')).toBe('keep');
  });
});
