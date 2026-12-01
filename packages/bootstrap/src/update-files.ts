import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PlanStepResult } from '@openldr/sync';

// Central management slice 4: the files that carry an approved OpenLDR update across a restart.
// All of them live in <dataDir>/update/, outside the install folder, so a swap never touches them.
//
//   request.json        written by the site (server or CLI) on approval. The launcher watches it and
//                       stops for the update. Read by everyone.
//   started-<attempt>   written by the NEW server once it listens. Only the helper waits on it. It is
//                       never deleted by the boot step, so the helper cannot miss it.
//   result.json         written only by the helper (rolled_back) or the app (failed, before any swap).
//                       Success is never written here: it is the started file.
//
// Every write goes to a temporary name in the same folder, then a rename, so a reader never sees half
// a file. Every read returns null for a missing or malformed file.

export interface UpdateApprover { id: string | null; name: string; capabilities: string[] | 'all' }

export interface UpdateRequest {
  /** A new UUID per approval. Names the started file, and ties a result to this attempt. */
  attempt: string;
  version: string;
  from: string;
  revision: number;
  approver: UpdateApprover;
  /** For each plugin, the permissions the approver was shown. Never shared between plugins. */
  reviewed: Record<string, string[]>;
  /** The steps already run before the update. */
  done: PlanStepResult[];
  /** finish: the update was the last step. continue: the rest of the plan runs after the restart. */
  then: 'finish' | 'continue';
  requestedAt: string;
}

export interface UpdateResult {
  attempt: string;
  version: string;
  from: string;
  outcome: 'rolled_back' | 'failed';
  error: string;
  at: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const VERSION = /^\d{1,9}\.\d{1,9}\.\d{1,9}$/;
const MAX = 2000;

const folder = (dataDir: string): string => join(dataDir, 'update');
const requestPath = (dataDir: string): string => join(folder(dataDir), 'request.json');
const resultPath = (dataDir: string): string => join(folder(dataDir), 'result.json');
const startedName = (attempt: string): string => `started-${attempt}`;

function writeAtomic(path: string, dir: string, body: string): void {
  mkdirSync(dir, { recursive: true });
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, body, { mode: 0o600 });
  renameSync(tmp, path);
}

function readJson(path: string): Record<string, unknown> | null {
  try {
    // A leading byte order mark is dropped: Windows PowerShell 5.1 writes one (the Windows helper).
    const v: unknown = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const text = (v: unknown, max = MAX): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
// A permission label can hold a serialized list (emit-fhir (resourceTypes: [...])), so labels take MAX.
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => text(x));

function approverOf(v: unknown): UpdateApprover | null {
  if (typeof v !== 'object' || v === null) return null;
  const a = v as Record<string, unknown>;
  if (!(a.id === null || text(a.id, 200)) || !text(a.name, 200)) return null;
  if (!(a.capabilities === 'all' || strings(a.capabilities))) return null;
  return { id: a.id as string | null, name: a.name, capabilities: a.capabilities as string[] | 'all' };
}

function reviewedOf(v: unknown): Record<string, string[]> | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const out: Record<string, string[]> = {};
  for (const [k, caps] of Object.entries(v)) {
    if (!text(k, 200) || !strings(caps)) return null;
    out[k] = caps;
  }
  return out;
}

function stepsOf(v: unknown): PlanStepResult[] | null {
  if (!Array.isArray(v)) return null;
  const out: PlanStepResult[] = [];
  for (const raw of v) {
    if (typeof raw !== 'object' || raw === null) return null;
    const s = raw as Record<string, unknown>;
    if (!['plugin', 'pack', 'setting', 'plan', 'openldr'].includes(s.kind as string)) return null;
    if (!text(s.id, 200) || !text(s.to, 200) || typeof s.ok !== 'boolean') return null;
    if (!(s.error === null || text(s.error))) return null;
    out.push({ kind: s.kind as PlanStepResult['kind'], id: s.id, to: s.to, ok: s.ok, error: s.error as string | null });
  }
  return out;
}

/** Writes the request, but only one its own reader accepts: the launcher acts on what readUpdateRequest
 *  returns, so a request it would read as null must never replace the file. Throws instead. */
export function writeUpdateRequest(dataDir: string, req: UpdateRequest): void {
  const body = `${JSON.stringify(req, null, 2)}\n`;
  if (requestOf(JSON.parse(body)) === null) throw new Error('the update request could not be read back, so it was not written');
  writeAtomic(requestPath(dataDir), folder(dataDir), body);
}

export function readUpdateRequest(dataDir: string): UpdateRequest | null {
  return requestOf(readJson(requestPath(dataDir)));
}

/** Central management slice 5: the Docker helper's reader. It uses this same validator, and tells a
 *  missing file from one that does not read (Codex #755 B, #774). The helper acts on neither. */
export type UpdateRequestFile = { kind: 'absent' } | { kind: 'invalid' } | { kind: 'ok'; req: UpdateRequest };

export function readUpdateRequestFile(dataDir: string): UpdateRequestFile {
  if (!existsSync(requestPath(dataDir))) return { kind: 'absent' };
  const req = requestOf(readJson(requestPath(dataDir)));
  return req ? { kind: 'ok', req } : { kind: 'invalid' };
}

function requestOf(r: Record<string, unknown> | null): UpdateRequest | null {
  if (!r) return null;
  if (!text(r.attempt) || !UUID.test(r.attempt)) return null;
  if (!text(r.version) || !VERSION.test(r.version) || !text(r.from) || !VERSION.test(r.from)) return null;
  if (typeof r.revision !== 'number' || !Number.isSafeInteger(r.revision) || r.revision < 1) return null;
  if (r.then !== 'finish' && r.then !== 'continue') return null;
  if (!text(r.requestedAt, 64)) return null;
  const approver = approverOf(r.approver);
  const reviewed = reviewedOf(r.reviewed);
  const done = stepsOf(r.done);
  if (!approver || !reviewed || !done) return null;
  return {
    attempt: r.attempt, version: r.version, from: r.from, revision: r.revision,
    approver, reviewed, done, then: r.then, requestedAt: r.requestedAt,
  };
}

export function writeUpdateResult(dataDir: string, res: UpdateResult): void {
  writeAtomic(resultPath(dataDir), folder(dataDir), `${JSON.stringify(res, null, 2)}\n`);
}

export function readUpdateResult(dataDir: string): UpdateResult | null {
  const r = readJson(resultPath(dataDir));
  if (!r) return null;
  if (!text(r.attempt) || !UUID.test(r.attempt)) return null;
  if (!text(r.version) || !VERSION.test(r.version) || !text(r.from) || !VERSION.test(r.from)) return null;
  if (r.outcome !== 'rolled_back' && r.outcome !== 'failed') return null;
  if (!text(r.error) || !text(r.at, 64)) return null;
  return { attempt: r.attempt, version: r.version, from: r.from, outcome: r.outcome, error: r.error, at: r.at };
}

/** Central management slice 5: the Docker self-update helper writes this every minute, so the api
 *  knows the helper is there and running. Only the helper writes it. */
export const UPDATER_HEARTBEAT = 'updater.json';

export interface UpdaterHeartbeat { version: string; at: string }

export function readUpdaterHeartbeat(dataDir: string): UpdaterHeartbeat | null {
  const r = readJson(join(folder(dataDir), UPDATER_HEARTBEAT));
  if (!r || !text(r.version) || !VERSION.test(r.version) || !text(r.at, 64) || Number.isNaN(Date.parse(r.at))) return null;
  return { version: r.version, at: r.at };
}

/** Removes the request and the result. The started files stay: the helper may still be reading. */
export function clearUpdateRequest(dataDir: string): void {
  rmSync(requestPath(dataDir), { force: true });
  rmSync(resultPath(dataDir), { force: true });
}

export function writeStarted(dataDir: string, attempt: string): void {
  if (!UUID.test(attempt)) throw new Error('not an update attempt id');
  writeAtomic(join(folder(dataDir), startedName(attempt)), folder(dataDir), `${new Date().toISOString()}\n`);
}

export function hasStarted(dataDir: string, attempt: string): boolean {
  return UUID.test(attempt) && existsSync(join(folder(dataDir), startedName(attempt)));
}

/** Removes the started files of every attempt but `keep`. Null removes them all. */
export function clearStartedExcept(dataDir: string, keep: string | null): void {
  let names: string[];
  try {
    names = readdirSync(folder(dataDir));
  } catch {
    return;
  }
  for (const n of names) {
    if (n.startsWith('started-') && n !== (keep === null ? null : startedName(keep))) rmSync(join(folder(dataDir), n), { force: true });
  }
}
