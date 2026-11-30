import { chmodSync, chownSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { IMAGES_NAME, IMAGES_SIG_NAME, RELEASE_PUBLIC_KEYS, verifyReleaseSums } from '@openldr/core/release-signature';
import { parseImagesList, type ImagesList } from '@openldr/release/images-list';
import { DEFAULT_UPDATE_BASE, download } from '../prepare-update';

// Central management slice 5: the Docker self-update helper's first step, before anything stops.
// It fetches IMAGES and its signature, checks the signature against the keys built into the helper,
// reads the list, and fetches each install file, checking its hash. Every refusal is an Error whose
// message is the line the site admin sees. It also holds the helper's side of the files it shares
// with the api in <dataDir>/update: the request it reads, and the result and heartbeat it writes.

const VERSION = /^\d{1,9}\.\d{1,9}\.\d{1,9}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** -1, 0 or 1. Both must be X.Y.Z. */
function compare(a: string, b: string): number {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1;
  return 0;
}

export interface PrepareDockerUpdateInput {
  version: string;
  /** The version this server runs now. */
  running: string;
  /** A folder for the download. The install files land in a new folder inside it. */
  workDir: string;
  /** Defaults to OPENLDR_UPDATE_BASE, then DEFAULT_UPDATE_BASE. */
  base?: string;
  /** Defaults to RELEASE_PUBLIC_KEYS. */
  keys?: readonly string[];
  fetch?: typeof fetch;
}

export async function prepareDockerUpdate(input: PrepareDockerUpdateInput): Promise<{ list: ImagesList; filesDir: string }> {
  const v = input.version;
  // Before any request: a version that is not X.Y.Z, or not newer, never reaches a URL (Review Focus 1).
  if (!VERSION.test(v)) throw new Error(`"${v.slice(0, 40)}" is not a version, so the update was not run.`);
  if (!VERSION.test(input.running)) throw new Error(`This server's own version "${input.running.slice(0, 40)}" is not a version.`);
  const order = compare(v, input.running);
  if (order === 0) throw new Error(`This server already runs OpenLDR ${v}.`);
  if (order < 0) throw new Error(`OpenLDR ${v} is older than ${input.running}, which this server runs. A plan never moves OpenLDR back.`);

  const get = input.fetch ?? fetch;
  const base = (input.base ?? process.env.OPENLDR_UPDATE_BASE ?? DEFAULT_UPDATE_BASE).replace(/\/+$/, '');
  const url = (file: string) => `${base}/v${v}/${file}`;
  mkdirSync(input.workDir, { recursive: true });
  const dl = mkdtempSync(join(input.workDir, 'docker-'));

  await download(get, url(IMAGES_NAME), IMAGES_NAME, join(dl, IMAGES_NAME));
  await download(get, url(IMAGES_SIG_NAME), IMAGES_SIG_NAME, join(dl, IMAGES_SIG_NAME));
  const text = readFileSync(join(dl, IMAGES_NAME));
  if (!verifyReleaseSums(text, readFileSync(join(dl, IMAGES_SIG_NAME), 'utf8'), input.keys ?? RELEASE_PUBLIC_KEYS)) {
    throw new Error(`IMAGES for ${v} is not signed by a key this install trusts, so it was not used.`);
  }
  const list = parseImagesList(text.toString('utf8'));
  if (list.version !== v) throw new Error(`IMAGES is for ${list.version}, not ${v}, so it was not used.`);
  if (list.manual !== null) throw new Error(`This release needs a hand step: ${list.manual}`);

  const filesDir = join(dl, 'files');
  mkdirSync(filesDir);
  for (const f of list.files) {
    const got = await download(get, url(f.asset), f.asset, join(filesDir, f.asset));
    if (got !== f.sha256) throw new Error(`${f.asset} does not match IMAGES, so the release was not used.`);
  }
  return { list, filesDir };
}

/** The fields of request.json the helper needs. The api writes the rest for itself. */
export interface DockerUpdateRequest { attempt: string; version: string; from: string; revision: number }

export type RequestFile = { kind: 'absent' } | { kind: 'invalid' } | { kind: 'ok'; req: DockerUpdateRequest };

/** Tells a missing request from one that does not read. The helper acts on neither; the api ends an
 *  `updating` revision with no readable request (Codex #755 B). */
export function readUpdateRequestFile(dataDir: string): RequestFile {
  let raw: string;
  try {
    raw = readFileSync(join(dataDir, 'update', 'request.json'), 'utf8');
  } catch {
    return { kind: 'absent' };
  }
  let r: Record<string, unknown>;
  try {
    const v: unknown = JSON.parse(raw.replace(/^﻿/, ''));
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return { kind: 'invalid' };
    r = v as Record<string, unknown>;
  } catch {
    return { kind: 'invalid' };
  }
  const { attempt, version, from, revision } = r;
  if (typeof attempt !== 'string' || !UUID.test(attempt)) return { kind: 'invalid' };
  if (typeof version !== 'string' || !VERSION.test(version) || typeof from !== 'string' || !VERSION.test(from)) return { kind: 'invalid' };
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1) return { kind: 'invalid' };
  return { kind: 'ok', req: { attempt, version, from, revision } };
}

/** The owner the api runs as (uid 10001, apps/server/Dockerfile). The helper runs as root and gives
 *  each file it writes to that user, so the api can read and remove it. */
export interface FileOwner { uid: number; gid: number }

function writeShared(dataDir: string, name: string, body: string, owner?: FileOwner): void {
  const dir = join(dataDir, 'update');
  mkdirSync(dir, { recursive: true });
  const path = join(dir, name);
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, body);
  chmodSync(tmp, 0o644);
  if (owner) chownSync(tmp, owner.uid, owner.gid);
  renameSync(tmp, path);
}

export interface HelperResult { attempt: string; version: string; from: string; outcome: 'rolled_back' | 'failed'; error: string; at: string }

export function writeHelperResult(dataDir: string, r: HelperResult, owner?: FileOwner): void {
  writeShared(dataDir, 'result.json', `${JSON.stringify(r, null, 2)}\n`, owner);
}

export function writeHelperHeartbeat(dataDir: string, h: { version: string; at: string }, owner?: FileOwner): void {
  writeShared(dataDir, 'updater.json', `${JSON.stringify(h)}\n`, owner);
}
