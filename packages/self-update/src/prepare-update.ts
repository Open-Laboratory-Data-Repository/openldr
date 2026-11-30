import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { promisify } from 'node:util';
import AdmZip from 'adm-zip';
import { RELEASE_PUBLIC_KEYS, RELEASE_SIG_NAME, verifyReleaseSums } from '@openldr/core';
import { archiveName, checkArchiveEntries, desktopLayout, releaseMarkerPath, type DesktopSystem } from '@openldr/release';

// Central management slice 4: fetch one OpenLDR release, check it, and unpack it beside the install
// as <installRoot>.new. Nothing here touches the running install: the helper script swaps the
// folders later, after the app has exited. Every failure is a plain-words error, and leaves no
// <installRoot>.new and no partial download behind.
//
// Order matters. The signature over SHA256SUMS is checked first, against the keys this install pins.
// Only then is the archive's hash compared with the line SHA256SUMS gives it, and only a matching
// archive is unpacked.

/** Where releases are published, as the desktop installer reads them: <base>/v<version>/<name>. */
export const DEFAULT_UPDATE_BASE = 'https://github.com/Open-Laboratory-Data-Repository/openldr/releases/download';

export interface PrepareUpdateInput {
  version: string;
  system: DesktopSystem;
  /** The folder the running app or launcher lives in, for example ~/.local/share/openldr-desktop. */
  installRoot: string;
  /** A folder for the download, best on the same disk as the install. Emptied again afterwards. */
  workDir: string;
  /** Defaults to OPENLDR_UPDATE_BASE, then DEFAULT_UPDATE_BASE. */
  base?: string;
  /** Defaults to RELEASE_PUBLIC_KEYS. */
  keys?: readonly string[];
  fetch?: typeof fetch;
}

const run = promisify(execFile);

async function download(get: typeof fetch, url: string, name: string, to: string): Promise<void> {
  let res: Response;
  try {
    res = await get(url);
  } catch (e) {
    throw new Error(`Could not download ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!res.ok) throw new Error(`Could not download ${name}: the server answered ${res.status}.`);
  let body: Buffer;
  try {
    body = Buffer.from(await res.arrayBuffer());
  } catch (e) {
    throw new Error(`The download of ${name} stopped part way: ${e instanceof Error ? e.message : String(e)}`);
  }
  const expected = Number(res.headers.get('content-length'));
  if (Number.isFinite(expected) && expected > 0 && body.length !== expected) {
    throw new Error(`The download of ${name} stopped part way (${body.length} of ${expected} bytes).`);
  }
  writeFileSync(`${to}.part`, body);
  renameSync(`${to}.part`, to);
}

/** The SHA-256 that SHA256SUMS gives `name`, or null. Lines are "<hex>  <name>" or "<hex> *<name>". */
function listedSum(sums: string, name: string): string | null {
  for (const line of sums.split('\n')) {
    const m = /^([0-9a-fA-F]{64}) [ *](.+)$/.exec(line.trim());
    if (m && m[2] === name) return m[1]!.toLowerCase();
  }
  return null;
}

/** Every file and folder under `dir`, relative and with forward slashes, as tar would list them. */
function entries(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      const rel = relative(dir, p).split(sep).join('/');
      if (statSync(p).isDirectory()) {
        out.push(`${rel}/`);
        walk(p);
      } else {
        out.push(rel);
      }
    }
  };
  walk(dir);
  return out;
}

function moveInto(from: string, to: string): void {
  try {
    renameSync(from, to);
  } catch (e) {
    // Another disk: copy, then remove the copy source.
    if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e;
    cpSync(from, to, { recursive: true, verbatimSymlinks: true });
    rmSync(from, { recursive: true, force: true });
  }
}

export async function prepareUpdate(input: PrepareUpdateInput): Promise<{ newRoot: string }> {
  const get = input.fetch ?? fetch;
  const base = (input.base ?? process.env.OPENLDR_UPDATE_BASE ?? DEFAULT_UPDATE_BASE).replace(/\/+$/, '');
  const keys = input.keys ?? RELEASE_PUBLIC_KEYS;
  const name = archiveName(input.version, input.system);
  const url = (file: string) => `${base}/v${input.version}/${file}`;
  const newRoot = `${input.installRoot}.new`;

  mkdirSync(input.workDir, { recursive: true });
  const dl = mkdtempSync(join(input.workDir, 'download-'));
  try {
    // 1. The signature over SHA256SUMS, against the pinned keys.
    await download(get, url('SHA256SUMS'), 'SHA256SUMS', join(dl, 'SHA256SUMS'));
    await download(get, url(RELEASE_SIG_NAME), RELEASE_SIG_NAME, join(dl, RELEASE_SIG_NAME));
    const sums = readFileSync(join(dl, 'SHA256SUMS'));
    const sig = readFileSync(join(dl, RELEASE_SIG_NAME), 'utf8');
    if (!verifyReleaseSums(sums, sig, keys)) {
      throw new Error(`The release ${input.version} is not signed by a key this install trusts, so it was not used.`);
    }

    // 2. The archive, against the line SHA256SUMS gives it.
    const want = listedSum(sums.toString('utf8'), name);
    if (!want) throw new Error(`SHA256SUMS of ${input.version} does not list ${name}.`);
    await download(get, url(name), name, join(dl, name));
    const got = createHash('sha256').update(readFileSync(join(dl, name))).digest('hex');
    if (got !== want) throw new Error(`The download of ${name} does not match SHA256SUMS, so it was not used.`);

    // 3. Unpack, then check what came out.
    const unpack = join(dl, 'unpack');
    mkdirSync(unpack);
    if (input.system === 'win32-x64') new AdmZip(join(dl, name)).extractAllTo(unpack, true);
    else await run('tar', ['-xzf', join(dl, name), '-C', unpack]);
    const problems = checkArchiveEntries(input.system, entries(unpack));
    if (problems.length > 0) throw new Error(`The release archive failed its check: ${problems.slice(0, 3).join('; ')}`);
    const markerFile = join(unpack, ...releaseMarkerPath(input.system).split('/'));
    const marker = JSON.parse(readFileSync(markerFile, 'utf8')) as { version?: unknown };
    if (marker.version !== input.version) {
      throw new Error(`openldr-release.json names ${String(marker.version)}, not ${input.version}, so the release was not used.`);
    }

    // 4. Beside the install. An earlier .new from a run that failed part way is replaced.
    rmSync(newRoot, { recursive: true, force: true });
    moveInto(join(unpack, desktopLayout(input.system).root), newRoot);
    return { newRoot };
  } catch (e) {
    rmSync(newRoot, { recursive: true, force: true });
    throw e;
  } finally {
    rmSync(dl, { recursive: true, force: true });
  }
}
