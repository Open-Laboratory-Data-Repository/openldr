import { describe, expect, it } from 'vitest';
import { parsePlanResult, parseSitePlan, SITE_PLAN_MAX_BUNDLES, type PlanResult, type SitePlan } from './site-plan';

const plan = (): SitePlan => ({
  plugins: [{ id: 'lab-bench', version: '0.6.7' }],
  packs: [{ id: 'lab-profile', version: '0.1.0' }],
  settings: { syncIntervalMinutes: 30, updateCheckEnabled: true },
});

const result = (): PlanResult => ({
  revision: 3,
  outcome: 'failed',
  by: 'cm-admin',
  at: '2026-11-30T12:00:00.000Z',
  steps: [
    { kind: 'plugin', id: 'lab-bench', to: '0.6.7', ok: true, error: null },
    { kind: 'pack', id: 'lab-profile', to: '0.1.0', ok: false, error: 'this pack needs lab-bench >=0.7.0' },
  ],
});

describe('parseSitePlan', () => {
  // Central management slice 4: the version of OpenLDR the site should run.
  it('keeps an OpenLDR version, and a plan without one still parses', () => {
    expect(parseSitePlan({ ...plan(), openldrVersion: '0.1.16' })).toEqual({ ...plan(), openldrVersion: '0.1.16' });
    expect(parseSitePlan(plan())).not.toHaveProperty('openldrVersion');
  });

  it('refuses an OpenLDR version that is not a plain version', () => {
    // Plain X.Y.Z only: no leading v and no release candidate, so the archive name is exact.
    for (const v of ['latest', '0.1', '', 16, 'v0.1.16', '0.1.16-rc.1', `0.1.${'9'.repeat(200)}`]) {
      expect(parseSitePlan({ ...plan(), openldrVersion: v })).toBeNull();
    }
  });

  it('parses a full plan', () => {
    expect(parseSitePlan(plan())).toEqual(plan());
  });

  it('parses an empty plan', () => {
    expect(parseSitePlan({ plugins: [], packs: [], settings: {} })).toEqual({ plugins: [], packs: [], settings: {} });
  });

  it('drops unknown keys', () => {
    const p = parseSitePlan({ ...plan(), version: '0.1.16', plugins: [{ id: 'lab-bench', version: '0.6.7', url: 'x' }] });
    expect(p).not.toHaveProperty('version');
    expect(p!.plugins[0]).not.toHaveProperty('url');
  });

  it('refuses a duplicate id in one list', () => {
    expect(parseSitePlan({ ...plan(), plugins: [{ id: 'a', version: '1' }, { id: 'a', version: '2' }] })).toBeNull();
  });

  it('refuses more than the maximum bundles', () => {
    const many = Array.from({ length: SITE_PLAN_MAX_BUNDLES + 1 }, (_, i) => ({ id: `p${i}`, version: '1.0.0' }));
    expect(parseSitePlan({ ...plan(), packs: many })).toBeNull();
    expect(parseSitePlan({ ...plan(), packs: many.slice(0, SITE_PLAN_MAX_BUNDLES) })).not.toBeNull();
  });

  it('refuses a bad id', () => {
    for (const id of ['', 'Lab-Bench', '-lab', 'lab bench', 'a'.repeat(201)]) {
      expect(parseSitePlan({ ...plan(), plugins: [{ id, version: '1' }] }), id).toBeNull();
    }
  });

  it('refuses a bad version', () => {
    expect(parseSitePlan({ ...plan(), plugins: [{ id: 'a', version: '' }] })).toBeNull();
    expect(parseSitePlan({ ...plan(), plugins: [{ id: 'a', version: 'v'.repeat(201) }] })).toBeNull();
  });

  it('refuses a sync interval outside 1 to 1440, and a non-boolean update check', () => {
    expect(parseSitePlan({ ...plan(), settings: { syncIntervalMinutes: 0 } })).toBeNull();
    expect(parseSitePlan({ ...plan(), settings: { syncIntervalMinutes: 1441 } })).toBeNull();
    expect(parseSitePlan({ ...plan(), settings: { syncIntervalMinutes: 1.5 } })).toBeNull();
    expect(parseSitePlan({ ...plan(), settings: { updateCheckEnabled: 'yes' } })).toBeNull();
  });

  it('refuses a setting it does not know', () => {
    expect(parseSitePlan({ ...plan(), settings: { mode: 'push' } })).toBeNull();
  });

  it('refuses a non-object and missing lists', () => {
    expect(parseSitePlan(null)).toBeNull();
    expect(parseSitePlan({ plugins: [], settings: {} })).toBeNull();
  });
});

describe('parsePlanResult', () => {
  it('parses a full result', () => {
    expect(parsePlanResult(result())).toEqual(result());
  });

  // Slice 4: an OpenLDR update step, and one more step than before in the largest result.
  it('accepts an OpenLDR update step', () => {
    const r = { ...result(), steps: [{ kind: 'openldr', id: 'openldr', to: '0.1.16', ok: false, error: 'OpenLDR 0.1.16 did not start' }] };
    expect(parsePlanResult(r)).toEqual(r);
  });

  it('refuses an unknown outcome, a bad revision, a bad time and a long error', () => {
    expect(parsePlanResult({ ...result(), outcome: 'skipped' })).toBeNull();
    expect(parsePlanResult({ ...result(), revision: -1 })).toBeNull();
    expect(parsePlanResult({ ...result(), revision: 1.5 })).toBeNull();
    expect(parsePlanResult({ ...result(), revision: 0 })).toBeNull();
    expect(parsePlanResult({ ...result(), at: '11/30/2026' })).toBeNull();
    const steps = [{ kind: 'pack', id: 'p', to: '1', ok: false, error: 'e'.repeat(2001) }];
    expect(parsePlanResult({ ...result(), steps })).toBeNull();
  });

  it("accepts a 'plan' step, for a revision whose changes could not be worked out", () => {
    const steps = [{ kind: 'plan', id: 'changes', to: '3', ok: false, error: 'could not work out the changes: db down' }];
    expect(parsePlanResult({ ...result(), steps })?.steps).toEqual(steps);
  });

  it('refuses an unknown step kind', () => {
    expect(parsePlanResult({ ...result(), steps: [{ kind: 'user', id: 'x', to: '1', ok: true, error: null }] })).toBeNull();
  });
});
