import { isIsoTime } from './iso-time';

// Central management slice 3: a one-off job IT at central asks one site to run, and what the site
// sends back. Both cross a trust boundary, so each side parses what it receives. Unknown keys drop.
// A job does nothing until a site administrator approves it at the site.

export type SiteJobKind = 'add_user' | 'disable_user' | 'reset_password';

export interface SiteJob {
  /** A UUID central makes. */
  id: string;
  kind: SiteJobKind;
  username: string;
  /** add_user only, and required there: one role, by slug. */
  role: string | null;
  /** add_user only. */
  name: string | null;
  /** add_user only. */
  email: string | null;
  /** The central user who asked, for the site admin to read. */
  requestedBy: string;
  requestedAt: string;
}

export type JobOutcome = 'done' | 'declined' | 'failed';

export interface JobResult {
  jobId: string;
  outcome: JobOutcome;
  /** The site administrator who approved or declined. */
  by: string;
  at: string;
  /** failed only. */
  error: string | null;
  /** done only, for add_user and reset_password. Sealed at rest on both sides. */
  temporaryPassword: string | null;
  /** done only: what did not finish, when the main change did (a reset whose sign-out failed). */
  note: string | null;
}

export const SITE_JOBS_MAX_OPEN = 50;

const SHORT = 200;
const LONG = 2000;
const USERNAME_MAX = 100;
const ROLE_MAX = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Characters that would start a new line or reorder text where a username is shown: C0 and C1
// controls, line and paragraph separators, and bidirectional overrides.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;

class Bad extends Error {}

const obj = (v: unknown): Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Bad();
  return v as Record<string, unknown>;
};
const str = (v: unknown, max: number): string => {
  if (typeof v !== 'string' || v.length === 0 || v.length > max || CONTROL.test(v)) throw new Bad();
  return v;
};
const optStr = (v: unknown, max: number): string | null => (v === null || v === undefined ? null : str(v, max));
const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T => {
  if (typeof v !== 'string' || !allowed.includes(v as T)) throw new Bad();
  return v as T;
};
const time = (v: unknown): string => {
  const s = str(v, SHORT);
  if (!isIsoTime(s)) throw new Bad();
  return s;
};
// Lowercase, as Postgres reads a uuid back: one job never looks like two.
const uuid = (v: unknown): string => {
  const s = str(v, 36);
  if (!UUID.test(s)) throw new Bad();
  return s.toLowerCase();
};

/** Parse a job. Returns null on any bad field. Never throws. */
export function parseSiteJob(raw: unknown): SiteJob | null {
  try {
    const j = obj(raw);
    const kind = oneOf(j.kind, ['add_user', 'disable_user', 'reset_password'] as const);
    const username = str(j.username, USERNAME_MAX);
    if (username !== username.trim()) throw new Bad();
    const role = optStr(j.role, ROLE_MAX);
    const name = optStr(j.name, SHORT);
    const email = optStr(j.email, SHORT);
    if (kind === 'add_user' ? role === null : role !== null || name !== null || email !== null) throw new Bad();
    return { id: uuid(j.id), kind, username, role, name, email, requestedBy: str(j.requestedBy, SHORT), requestedAt: time(j.requestedAt) };
  } catch (e) {
    if (e instanceof Bad) return null;
    throw e;
  }
}

/** Parse a site's result for one job. Returns null on any bad field. Never throws. */
export function parseJobResult(raw: unknown): JobResult | null {
  try {
    const r = obj(raw);
    const outcome = oneOf(r.outcome, ['done', 'declined', 'failed'] as const);
    const error = r.error === null ? null : str(r.error, LONG);
    const temporaryPassword = r.temporaryPassword === null ? null : str(r.temporaryPassword, SHORT);
    if ((outcome === 'failed') !== (error !== null)) throw new Bad();
    if (temporaryPassword !== null && outcome !== 'done') throw new Bad();
    const note = r.note === undefined || r.note === null ? null : str(r.note, LONG);
    if (note !== null && outcome !== 'done') throw new Bad();
    return { jobId: uuid(r.jobId), outcome, by: str(r.by, SHORT), at: time(r.at), error, temporaryPassword, note };
  } catch (e) {
    if (e instanceof Bad) return null;
    throw e;
  }
}
