import { isIsoTime } from './iso-time';

// Central management slice 2: the plan IT at central keeps for one site, and what the site sends
// back about one revision of it. Both cross a trust boundary, so each side parses what it receives.
// Unknown keys drop. Central sends ids and versions only; the site fetches bundles from its own
// registries. A plan never removes anything (plan call 2). Slice 4 adds the OpenLDR version the
// site should run: a plain X.Y.Z, so the release archive's name is exact.

export interface PlanBundle { id: string; version: string }

export interface SitePlan {
  plugins: PlanBundle[];
  packs: PlanBundle[];
  settings: { syncIntervalMinutes?: number; updateCheckEnabled?: boolean };
  /** The OpenLDR version this site should run. Absent: central has no view. */
  openldrVersion?: string;
}

export const SITE_PLAN_MAX_BUNDLES = 100;

export type PlanOutcome = 'applied' | 'declined' | 'failed';

export interface PlanStepResult {
  /** 'plan' is the whole revision: used when the changes could not be worked out at all. */
  kind: 'plugin' | 'pack' | 'setting' | 'plan' | 'openldr';
  id: string;
  to: string;
  ok: boolean;
  error: string | null;
}

export interface PlanResult {
  revision: number;
  outcome: PlanOutcome;
  /** The site administrator who approved or declined. */
  by: string;
  at: string;
  steps: PlanStepResult[];
}

const SHORT = 200;
const LONG = 2000;
// The marketplace's bundle id shape (packages/cli/src/market.ts parseBundleSpec).
const BUNDLE_ID = /^[a-z0-9][a-z0-9._-]*$/;
const SETTING_KEYS = ['syncIntervalMinutes', 'updateCheckEnabled'] as const;
/** A plain release version. No leading v and no release candidate. */
const PLAIN_VERSION = /^\d{1,9}\.\d{1,9}\.\d{1,9}$/;

class Bad extends Error {}

const obj = (v: unknown): Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Bad();
  return v as Record<string, unknown>;
};
const str = (v: unknown, max: number): string => {
  if (typeof v !== 'string' || v.length === 0 || v.length > max) throw new Bad();
  return v;
};
const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T => {
  if (typeof v !== 'string' || !allowed.includes(v as T)) throw new Bad();
  return v as T;
};

const bundles = (v: unknown): PlanBundle[] => {
  if (!Array.isArray(v) || v.length > SITE_PLAN_MAX_BUNDLES) throw new Bad();
  const seen = new Set<string>();
  return v.map((raw) => {
    const b = obj(raw);
    const id = str(b.id, SHORT);
    if (!BUNDLE_ID.test(id) || seen.has(id)) throw new Bad();
    seen.add(id);
    return { id, version: str(b.version, SHORT) };
  });
};

const settings = (v: unknown): SitePlan['settings'] => {
  const s = obj(v);
  for (const k of Object.keys(s)) if (!SETTING_KEYS.includes(k as (typeof SETTING_KEYS)[number])) throw new Bad();
  const out: SitePlan['settings'] = {};
  if (s.syncIntervalMinutes !== undefined) {
    const n = s.syncIntervalMinutes;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 1440) throw new Bad();
    out.syncIntervalMinutes = n;
  }
  if (s.updateCheckEnabled !== undefined) {
    if (typeof s.updateCheckEnabled !== 'boolean') throw new Bad();
    out.updateCheckEnabled = s.updateCheckEnabled;
  }
  return out;
};

/** Parse a plan. Returns null on any bad field. Never throws. */
export function parseSitePlan(raw: unknown): SitePlan | null {
  try {
    const p = obj(raw);
    const out: SitePlan = { plugins: bundles(p.plugins), packs: bundles(p.packs), settings: settings(p.settings) };
    if (p.openldrVersion !== undefined) {
      if (typeof p.openldrVersion !== 'string' || !PLAIN_VERSION.test(p.openldrVersion)) throw new Bad();
      out.openldrVersion = p.openldrVersion;
    }
    return out;
  } catch (e) {
    if (e instanceof Bad) return null;
    throw e;
  }
}

const step = (raw: unknown): PlanStepResult => {
  const s = obj(raw);
  if (typeof s.ok !== 'boolean') throw new Bad();
  return {
    kind: oneOf(s.kind, ['plugin', 'pack', 'setting', 'plan', 'openldr'] as const),
    id: str(s.id, SHORT),
    to: str(s.to, SHORT),
    ok: s.ok,
    error: s.error === null ? null : str(s.error, LONG),
  };
};

/** Parse a site's result for one revision. Returns null on any bad field. Never throws. */
export function parsePlanResult(raw: unknown): PlanResult | null {
  try {
    const r = obj(raw);
    const revision = r.revision;
    if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1) throw new Bad();
    const at = str(r.at, SHORT);
    if (!isIsoTime(at)) throw new Bad();
    if (!Array.isArray(r.steps) || r.steps.length > 2 * SITE_PLAN_MAX_BUNDLES + SETTING_KEYS.length + 1) throw new Bad();
    return {
      revision,
      outcome: oneOf(r.outcome, ['applied', 'declined', 'failed'] as const),
      by: str(r.by, SHORT),
      at,
      steps: r.steps.map(step),
    };
  } catch (e) {
    if (e instanceof Bad) return null;
    throw e;
  }
}
