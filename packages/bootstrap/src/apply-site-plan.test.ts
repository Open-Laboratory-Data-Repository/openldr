import { describe, it, expect, vi } from 'vitest';
import type { ReceivedPlanRow } from '@openldr/db';
import type { SitePlan } from '@openldr/sync';
import { applySitePlan, declineSitePlan, StalePlanError, type ApplyDeps } from './apply-site-plan';
import type { PlanStep } from './plan-difference';

const NOW = new Date('2026-11-30T12:00:00.000Z');
const approver = { id: 'u1', name: 'site-admin', capabilities: ['marketplace.manage', 'roles.manage'] };
const plan: SitePlan = { plugins: [{ id: 'lab-bench', version: '0.6.7' }], packs: [{ id: 'lab-profile', version: '0.1.0' }], settings: { syncIntervalMinutes: 30 } };
const steps: PlanStep[] = [
  { kind: 'plugin', id: 'lab-bench', from: '0.6.2', to: '0.6.7', capabilities: ['fhir:read'], problem: null },
  { kind: 'pack', id: 'lab-profile', from: null, to: '0.1.0', capabilities: [], problem: null },
  { kind: 'setting', id: 'syncIntervalMinutes', from: '15', to: '30', problem: null },
];

function deps(over: Partial<ApplyDeps> = {}, state: ReceivedPlanRow['state'] = 'waiting') {
  let row: ReceivedPlanRow = { revision: 3, plan, receivedAt: NOW, state, result: null, resultAt: null, resultSent: false };
  const d: ApplyDeps = {
    store: {
      get: vi.fn(async () => row),
      receive: vi.fn(async () => false),
      startApply: vi.fn(async (r: number) => {
        if (r !== row.revision || !['waiting', 'failed'].includes(row.state)) return false;
        row = { ...row, state: 'applying' };
        return true;
      }),
      finish: vi.fn(async (r: number, s: 'applied' | 'declined' | 'failed', result: unknown, at: string) => {
        const from = s === 'declined' ? ['waiting', 'failed'] : ['applying'];
        if (r !== row.revision || !from.includes(row.state)) return false;
        row = { ...row, state: s, result, resultAt: at, resultSent: false };
        return true;
      }),
      markResultSent: vi.fn(async () => undefined),
    },
    difference: vi.fn(async () => steps),
    findBundle: vi.fn(async ({ id }: { id: string }) => ({ manifest: { id, type: id === 'lab-profile' ? 'content-pack' : 'plugin', capabilities: ['fhir:read'] } }) as never),
    install: vi.fn(async (b: { manifest: { id: string; type: string } }) => (b.manifest.type === 'content-pack'
      ? { kind: 'content-pack', id: b.manifest.id, version: '0.1.0', status: 'installed' }
      : { kind: 'plugin', id: b.manifest.id, version: '0.6.7' }) as never),
    setSyncInterval: vi.fn(async () => undefined),
    setUpdateCheck: vi.fn(async () => undefined),
    audit: vi.fn(async () => undefined),
    now: () => NOW,
    ...over,
  };
  return { d, row: () => row };
}

describe('applySitePlan', () => {
  it('runs the steps in order and stores an applied result', async () => {
    const { d, row } = deps();
    const r = await applySitePlan(d, 3, approver);
    expect(r).toEqual({
      revision: 3, outcome: 'applied', by: 'site-admin', at: NOW.toISOString(),
      steps: [
        { kind: 'plugin', id: 'lab-bench', to: '0.6.7', ok: true, error: null },
        { kind: 'pack', id: 'lab-profile', to: '0.1.0', ok: true, error: null },
        { kind: 'setting', id: 'syncIntervalMinutes', to: '30', ok: true, error: null },
      ],
    });
    expect(row()).toMatchObject({ state: 'applied', resultAt: NOW.toISOString() });
    // The plugin's capabilities are acknowledged by the approver; a pack gets the approver's capabilities.
    expect(d.install).toHaveBeenNthCalledWith(1, expect.anything(), expect.objectContaining({
      actor: { id: 'u1', name: 'site-admin' },
      approval: { approvedBy: 'site-admin', acknowledgedCapabilities: ['fhir:read'] },
      installerCapabilities: approver.capabilities,
    }));
    expect(d.setSyncInterval).toHaveBeenCalledWith(30, approver);
    expect(d.audit).toHaveBeenCalledWith('central.plan.apply', expect.objectContaining({ revision: 3, outcome: 'applied' }), approver);
  });

  it('stops at the first failure: the second of three fails, the third never runs', async () => {
    const { d, row } = deps({
      install: vi.fn(async (b: { manifest: { id: string; type: string } }) => (b.manifest.type === 'content-pack'
        ? { kind: 'content-pack', id: b.manifest.id, version: '0.1.0', status: 'failed', failedStep: 2, error: 'this pack needs lab-bench >=0.7.0' }
        : { kind: 'plugin', id: b.manifest.id, version: '0.6.7' }) as never),
    });
    const r = await applySitePlan(d, 3, approver);
    expect(r.outcome).toBe('failed');
    expect(r.steps).toEqual([
      { kind: 'plugin', id: 'lab-bench', to: '0.6.7', ok: true, error: null },
      { kind: 'pack', id: 'lab-profile', to: '0.1.0', ok: false, error: 'step 2: this pack needs lab-bench >=0.7.0' },
    ]);
    expect(d.setSyncInterval).not.toHaveBeenCalled();
    expect(row().state).toBe('failed');
  });

  it("the plugin store's CE refusal is that step's error", async () => {
    const { d } = deps({ install: vi.fn(async () => { throw new Error('artifact lab-bench@0.6.7 is not compatible with CE 0.1.15 (requires >=0.1.16)'); }) });
    const r = await applySitePlan(d, 3, approver);
    expect(r.steps[0]).toEqual({ kind: 'plugin', id: 'lab-bench', to: '0.6.7', ok: false, error: 'artifact lab-bench@0.6.7 is not compatible with CE 0.1.15 (requires >=0.1.16)' });
    expect(r.steps).toHaveLength(1);
  });

  it('a version the registry lacks fails at its step', async () => {
    const { d } = deps({ findBundle: vi.fn(async () => { throw new Error('lab-bench@0.6.7 is not in any enabled registry'); }) });
    const r = await applySitePlan(d, 3, approver);
    expect(r.steps[0]).toMatchObject({ ok: false, error: 'lab-bench@0.6.7 is not in any enabled registry' });
    expect(d.install).not.toHaveBeenCalled();
  });

  it('refuses to install a bundle of another type than the plan says, at its step', async () => {
    const { d } = deps({ findBundle: vi.fn(async () => ({ manifest: { id: 'lab-bench', type: 'content-pack', capabilities: [] } }) as never) });
    const r = await applySitePlan(d, 3, approver);
    expect(r.steps[0]).toEqual({ kind: 'plugin', id: 'lab-bench', to: '0.6.7', ok: false, error: 'lab-bench is a content-pack, not a plugin' });
    expect(d.install).not.toHaveBeenCalled();
  });

  it('a stale revision throws StalePlanError and changes nothing', async () => {
    const { d } = deps();
    await expect(applySitePlan(d, 2, approver)).rejects.toBeInstanceOf(StalePlanError);
    expect(d.install).not.toHaveBeenCalled();
    expect(d.store.finish).not.toHaveBeenCalled();
  });

  it('approves again after a failure', async () => {
    const { d } = deps({}, 'failed');
    expect((await applySitePlan(d, 3, approver)).outcome).toBe('applied');
  });

  it('a difference that cannot be read fails the revision and says why', async () => {
    const { d, row } = deps({ difference: vi.fn(async () => { throw new Error('db down'); }) });
    const r = await applySitePlan(d, 3, approver);
    expect(r.outcome).toBe('failed');
    expect(r.steps).toEqual([{ kind: 'plan', id: 'changes', to: '3', ok: false, error: 'could not work out the changes: db down' }]);
    expect(row().state).toBe('failed');
  });

  it('the update check step sets it', async () => {
    const { d } = deps({ difference: vi.fn(async () => [{ kind: 'setting', id: 'updateCheckEnabled', from: 'on', to: 'off', problem: null }] as PlanStep[]) });
    await applySitePlan(d, 3, approver);
    expect(d.setUpdateCheck).toHaveBeenCalledWith(false, approver);
  });
});

describe('declineSitePlan', () => {
  it('stores declined, touches nothing, and audits', async () => {
    const { d, row } = deps();
    const r = await declineSitePlan(d, 3, approver);
    expect(r).toEqual({ revision: 3, outcome: 'declined', by: 'site-admin', at: NOW.toISOString(), steps: [] });
    expect(row().state).toBe('declined');
    expect(d.install).not.toHaveBeenCalled();
    expect(d.audit).toHaveBeenCalledWith('central.plan.decline', { revision: 3 }, approver);
  });

  it('a stale or mid-apply revision throws StalePlanError', async () => {
    const { d } = deps({}, 'applying');
    await expect(declineSitePlan(d, 3, approver)).rejects.toBeInstanceOf(StalePlanError);
    const other = deps();
    await expect(declineSitePlan(other.d, 9, approver)).rejects.toBeInstanceOf(StalePlanError);
  });
});
