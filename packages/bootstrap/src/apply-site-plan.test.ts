import { describe, it, expect, vi } from 'vitest';
import type { ReceivedPlanRow } from '@openldr/db';
import type { SitePlan } from '@openldr/sync';
import { applySitePlan, continueAfterUpdate, declineSitePlan, recoverInterruptedApply, auditActorOf, ApplyBusyError, StalePlanError, type ApplyDeps, type UpdateStarted } from './apply-site-plan';
import type { PlanResult } from '@openldr/sync';
import type { PlanStep } from './plan-difference';

const NOW = new Date('2026-11-30T12:00:00.000Z');
/** A finished result (not an update in progress). */
const finished = (r: PlanResult | UpdateStarted): PlanResult => { if (r.outcome === 'updating') throw new Error('an update started'); return r; };
const ATTEMPT = '7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e';
const approver = { id: 'u1', name: 'site-admin', capabilities: ['marketplace.manage', 'roles.manage'] };
// What the approver was shown for each plugin (Codex Task 6 finding 3).
const reviewed = { 'lab-bench': ['fhir:read'] };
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
      startUpdate: vi.fn(async (r: number) => {
        if (r !== row.revision || row.state !== 'applying') return false;
        row = { ...row, state: 'updating' };
        return true;
      }),
      finish: vi.fn(async (r: number, s: 'applied' | 'declined' | 'failed', result: unknown, at: string) => {
        const from = s === 'declined' ? ['waiting', 'failed'] : ['applying', 'updating'];
        if (r !== row.revision || !from.includes(row.state)) return false;
        row = { ...row, state: s, result, resultAt: at, resultSent: false };
        return true;
      }),
      markResultSent: vi.fn(async () => undefined),
      recoverInterrupted: vi.fn(async () => false),
    },
    difference: vi.fn(async () => steps),
    findBundle: vi.fn(async ({ id }: { id: string }) => ({ manifest: { id, type: id === 'lab-profile' ? 'content-pack' : 'plugin', capabilities: ['fhir:read'] } }) as never),
    install: vi.fn(async (b: { manifest: { id: string; type: string } }) => (b.manifest.type === 'content-pack'
      ? { kind: 'content-pack', id: b.manifest.id, version: '0.1.0', status: 'installed' }
      : { kind: 'plugin', id: b.manifest.id, version: '0.6.7' }) as never),
    setSyncInterval: vi.fn(async () => undefined),
    setUpdateCheck: vi.fn(async () => undefined),
    audit: vi.fn(async () => undefined),
    writeUpdateRequest: vi.fn(),
    newAttempt: () => ATTEMPT,
    exclusive: (work) => work(),
    now: () => NOW,
    ...over,
  };
  return { d, row: () => row };
}

describe('applySitePlan', () => {
  it('runs the steps in order and stores an applied result', async () => {
    const { d, row } = deps();
    const r = finished(await applySitePlan(d, 3, approver, reviewed));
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
    const r = finished(await applySitePlan(d, 3, approver, reviewed));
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
    const r = finished(await applySitePlan(d, 3, approver, reviewed));
    expect(r.steps[0]).toEqual({ kind: 'plugin', id: 'lab-bench', to: '0.6.7', ok: false, error: 'artifact lab-bench@0.6.7 is not compatible with CE 0.1.15 (requires >=0.1.16)' });
    expect(r.steps).toHaveLength(1);
  });

  it('a version the registry lacks fails at its step', async () => {
    const { d } = deps({ findBundle: vi.fn(async () => { throw new Error('lab-bench@0.6.7 is not in any enabled registry'); }) });
    const r = finished(await applySitePlan(d, 3, approver, reviewed));
    expect(r.steps[0]).toMatchObject({ ok: false, error: 'lab-bench@0.6.7 is not in any enabled registry' });
    expect(d.install).not.toHaveBeenCalled();
  });

  it('refuses to install a bundle of another type than the plan says, at its step', async () => {
    const { d } = deps({ findBundle: vi.fn(async () => ({ manifest: { id: 'lab-bench', type: 'content-pack', capabilities: [] } }) as never) });
    const r = finished(await applySitePlan(d, 3, approver, reviewed));
    expect(r.steps[0]).toEqual({ kind: 'plugin', id: 'lab-bench', to: '0.6.7', ok: false, error: 'lab-bench is a content-pack, not a plugin' });
    expect(d.install).not.toHaveBeenCalled();
  });

  it('a stale revision throws StalePlanError and changes nothing', async () => {
    const { d } = deps();
    await expect(applySitePlan(d, 2, approver, reviewed)).rejects.toBeInstanceOf(StalePlanError);
    expect(d.install).not.toHaveBeenCalled();
    expect(d.store.finish).not.toHaveBeenCalled();
  });

  it('approves again after a failure', async () => {
    const { d } = deps({}, 'failed');
    expect((await applySitePlan(d, 3, approver, reviewed)).outcome).toBe('applied');
  });

  it('a difference that cannot be read fails the revision and says why', async () => {
    const { d, row } = deps({ difference: vi.fn(async () => { throw new Error('db down'); }) });
    const r = finished(await applySitePlan(d, 3, approver, reviewed));
    expect(r.outcome).toBe('failed');
    expect(r.steps).toEqual([{ kind: 'plan', id: 'changes', to: '3', ok: false, error: 'could not work out the changes: db down' }]);
    expect(row().state).toBe('failed');
  });

  it('the update check step sets it', async () => {
    const { d } = deps({ difference: vi.fn(async () => [{ kind: 'setting', id: 'updateCheckEnabled', from: 'on', to: 'off', problem: null }] as PlanStep[]) });
    await applySitePlan(d, 3, approver, reviewed);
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

// Codex Task 6 findings 1 to 3.
describe('applySitePlan: results central can read, interruptions, and reviewed permissions', () => {
  it('clips a long install error and fills an empty one, so central can parse the result', async () => {
    const { d } = deps({ install: vi.fn(async () => { throw new Error('x'.repeat(5000)); }) });
    const r = finished(await applySitePlan(d, 3, approver, reviewed));
    expect(r.steps[0].error).toHaveLength(2000);
    const empty = deps({ install: vi.fn(async () => { throw new Error(''); }) });
    expect(finished(await applySitePlan(empty.d, 3, approver, reviewed)).steps[0].error).toBe('failed with no message');
    const { parsePlanResult } = await import('@openldr/sync');
    expect(parsePlanResult(r)).not.toBeNull();
  });

  it('clips a long approver name', async () => {
    const { d } = deps();
    const r = finished(await applySitePlan(d, 3, { ...approver, name: 'n'.repeat(300) }, reviewed));
    expect(r.by).toHaveLength(200);
  });

  it('a failed read right after the apply starts ends the revision as failed, so it can be approved again', async () => {
    const { d, row } = deps();
    const realGet = d.store.get;
    let calls = 0;
    d.store.get = vi.fn(async () => { calls += 1; if (calls === 1) throw new Error('db blip'); return realGet(); });
    const r = finished(await applySitePlan(d, 3, approver, reviewed));
    expect(r.outcome).toBe('failed');
    expect(r.steps[0]).toMatchObject({ kind: 'plan', ok: false });
    expect(row().state).toBe('failed');
  });

  it('refuses a plugin that now asks for permissions the approver was not shown', async () => {
    const { d } = deps({ findBundle: vi.fn(async ({ id }: { id: string }) => ({ manifest: { id, type: 'plugin', capabilities: ['fhir:read', 'net:egress'] } }) as never) });
    const r = finished(await applySitePlan(d, 3, approver, reviewed));
    expect(r.steps[0]).toEqual({ kind: 'plugin', id: 'lab-bench', to: '0.6.7', ok: false, error: 'lab-bench now asks for permissions you were not shown: net:egress. Look at the changes again.' });
    expect(d.install).not.toHaveBeenCalled();
  });

  it('acknowledges only what was reviewed, even when the bundle asks for less', async () => {
    const { d } = deps({ findBundle: vi.fn(async ({ id }: { id: string }) => ({ manifest: { id, type: id === 'lab-profile' ? 'content-pack' : 'plugin', capabilities: [] } }) as never) });
    await applySitePlan(d, 3, approver, reviewed);
    expect(d.install).toHaveBeenNthCalledWith(1, expect.anything(), expect.objectContaining({ approval: { approvedBy: 'site-admin', acknowledgedCapabilities: [] } }));
  });
});

describe('recoverInterruptedApply', () => {
  it('turns an applying revision into failed with a message to approve again, and leaves others alone', async () => {
    const { recoverInterruptedApply } = await import('./apply-site-plan');
    const applying = deps({}, 'applying');
    applying.d.store.recoverInterrupted = vi.fn(async () => true);
    expect(await recoverInterruptedApply(applying.d.store, NOW, (w) => w())).toBe(true);
    expect(applying.d.store.recoverInterrupted).toHaveBeenCalledWith(expect.objectContaining({
      revision: 3, outcome: 'failed', by: 'system',
      steps: [{ kind: 'plan', id: 'changes', to: '3', ok: false, error: 'the apply was interrupted by a restart; approve again to finish it' }],
    }), NOW.toISOString());
    const waiting = deps({}, 'waiting');
    expect(await recoverInterruptedApply(waiting.d.store, NOW, (w) => w())).toBe(false);
    expect(waiting.d.store.recoverInterrupted).not.toHaveBeenCalled();
  });
});

// Codex Task 8 finding 5: the CLI applies in its own process, so a server start must not mark a
// live apply failed. Both hold one database lock; these fakes stand in for it (runExclusive is
// proved on real PostgreSQL in exclusive.live.test.ts).
describe('the apply lock', () => {
  function lock() {
    let held = false;
    return async <T>(work: () => Promise<T>): Promise<T> => {
      if (held) throw new ApplyBusyError();
      held = true;
      try { return await work(); } finally { held = false; }
    };
  }

  it('a recovery while an apply runs changes nothing, and the apply ends applied', async () => {
    const exclusive = lock();
    let recovered: boolean | undefined;
    const { d, row } = deps({
      exclusive,
      setSyncInterval: vi.fn(async () => {
        // A server starts mid-apply.
        recovered = await recoverInterruptedApply(d.store, NOW, exclusive);
      }),
    });
    (d.store.recoverInterrupted as ReturnType<typeof vi.fn>).mockImplementation(async () => { throw new Error('must not run'); });
    const r = finished(await applySitePlan(d, 3, approver, reviewed));
    expect(recovered).toBe(false);
    expect(r.outcome).toBe('applied');
    expect(row().state).toBe('applied');
  });

  it('a second apply while one runs is refused before anything starts', async () => {
    const { d } = deps({ exclusive: async () => { throw new ApplyBusyError(); } });
    await expect(applySitePlan(d, 3, approver, reviewed)).rejects.toBeInstanceOf(StalePlanError);
    expect(d.store.startApply).not.toHaveBeenCalled();
  });

  it('with no apply running, recovery takes the lock and marks applying failed', async () => {
    const { d } = deps({}, 'applying');
    (d.store.recoverInterrupted as ReturnType<typeof vi.fn>).mockResolvedValue(true);
    expect(await recoverInterruptedApply(d.store, NOW, lock())).toBe(true);
    expect(d.store.recoverInterrupted).toHaveBeenCalled();
  });

  it('an apply whose finish is refused is audited and then reported stale, not as applied', async () => {
    const { d } = deps();
    (d.store.finish as ReturnType<typeof vi.fn>).mockResolvedValue(false);
    await expect(applySitePlan(d, 3, approver, reviewed)).rejects.toBeInstanceOf(StalePlanError);
    expect(d.audit).toHaveBeenCalledWith('central.plan.apply', expect.objectContaining({ revision: 3, stored: false }), approver);
  });
});

// Codex Task 8 finding 2: a CLI approval is audited as the CLI actor, not as a user.
describe('auditActorOf', () => {
  it('keeps the caller\'s own audit actor', () => {
    const cli = { actorType: 'cli' as const, actorId: null, actorName: 'fred' };
    expect(auditActorOf({ id: null, name: 'fred', auditActor: cli })).toBe(cli);
  });
  it('without one, a Studio user', () => {
    expect(auditActorOf({ id: 'u1', name: 'site-admin' })).toEqual({ actorType: 'user', actorId: 'u1', actorName: 'site-admin' });
  });
});

// Live check 2026-11-30: a real plugin's capabilities are objects. Approval compares their labels,
// and the install acknowledges the manifest's own objects, which the plugin runtime compares exactly.
describe('capability objects', () => {
  const objCaps = [{ kind: 'host:db' }, { kind: 'emit-fhir', resourceTypes: ['Patient'] }];
  const objDeps = (over: Partial<ApplyDeps> = {}) => deps({
    difference: vi.fn(async () => [steps[0]]),
    findBundle: vi.fn(async ({ id }: { id: string }) => ({ manifest: { id, type: 'plugin', capabilities: objCaps } }) as never),
    ...over,
  });

  it('applies when the labels shown match, and acknowledges the manifest objects', async () => {
    const { d } = objDeps();
    const r = finished(await applySitePlan(d, 3, approver, { 'lab-bench': ['host:db', 'emit-fhir (resourceTypes: ["Patient"])'] }));
    expect(r.outcome).toBe('applied');
    expect(d.install).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      approval: { approvedBy: 'site-admin', acknowledgedCapabilities: objCaps },
    }));
  });

  it('refuses, naming the label, when a capability was not shown', async () => {
    const { d } = objDeps();
    const r = finished(await applySitePlan(d, 3, approver, { 'lab-bench': ['host:db'] }));
    expect(r.outcome).toBe('failed');
    expect(r.steps[0].error).toContain('emit-fhir (resourceTypes: ["Patient"])');
    expect(r.steps[0].error).not.toContain('[object Object]');
    expect(d.install).not.toHaveBeenCalled();
  });
});

// Central management slice 4: an approved plan updates OpenLDR.
describe('applySitePlan, the OpenLDR update step', () => {
  const update = (over: Partial<Extract<PlanStep, { kind: 'openldr' }>> = {}): PlanStep =>
    ({ kind: 'openldr', id: 'openldr', from: '0.1.15', to: '0.1.16', first: false, problem: null, ...over });

  it('runs last: the other steps first, then it writes the request and holds the revision as updating', async () => {
    const { d, row } = deps({ difference: vi.fn(async () => [...steps, update()]) });
    const r = await applySitePlan(d, 3, approver, reviewed);
    expect(r).toEqual({ revision: 3, outcome: 'updating', version: '0.1.16', at: NOW.toISOString() });
    expect(row().state).toBe('updating');
    expect(d.install).toHaveBeenCalledTimes(2);
    expect(d.writeUpdateRequest).toHaveBeenCalledWith({
      attempt: ATTEMPT, version: '0.1.16', from: '0.1.15', revision: 3,
      approver: { id: 'u1', name: 'site-admin', capabilities: approver.capabilities },
      reviewed, then: 'finish', requestedAt: NOW.toISOString(),
      done: [
        { kind: 'plugin', id: 'lab-bench', to: '0.6.7', ok: true, error: null },
        { kind: 'pack', id: 'lab-profile', to: '0.1.0', ok: true, error: null },
        { kind: 'setting', id: 'syncIntervalMinutes', to: '30', ok: true, error: null },
      ],
    });
    expect(d.audit).toHaveBeenCalledWith('central.plan.update', { revision: 3, attempt: ATTEMPT, from: '0.1.15', to: '0.1.16', then: 'finish' }, approver);
  });

  it('first: runs before any other step, and the rest waits for the restart', async () => {
    const { d, row } = deps({ difference: vi.fn(async () => [update({ first: true }), ...steps]) });
    expect(await applySitePlan(d, 3, approver, reviewed)).toMatchObject({ outcome: 'updating' });
    expect(row().state).toBe('updating');
    expect(d.install).not.toHaveBeenCalled();
    expect(d.writeUpdateRequest).toHaveBeenCalledWith(expect.objectContaining({ then: 'continue', done: [] }));
  });

  it('an update with a problem fails the plan at that step and writes no request', async () => {
    const why = 'This server runs in Docker. Update it by hand, as the upgrading guide says.';
    const { d, row } = deps({ difference: vi.fn(async () => [update({ problem: why })]) });
    const r = await applySitePlan(d, 3, approver, reviewed);
    expect(r).toMatchObject({ outcome: 'failed', steps: [{ kind: 'openldr', id: 'openldr', to: '0.1.16', ok: false, error: why }] });
    expect(row().state).toBe('failed');
    expect(d.writeUpdateRequest).not.toHaveBeenCalled();
  });

  it('a request that cannot be written fails the plan, and nothing restarts', async () => {
    const { d, row } = deps({ difference: vi.fn(async () => [update()]), writeUpdateRequest: vi.fn(() => { throw new Error('disk full'); }) });
    const r = await applySitePlan(d, 3, approver, reviewed);
    expect(r).toMatchObject({ outcome: 'failed', steps: [{ kind: 'openldr', ok: false, error: 'the update could not be started: disk full' }] });
    expect(row().state).toBe('failed');
  });

  it('a second approval while updating is stale and writes nothing more', async () => {
    const { d } = deps({ difference: vi.fn(async () => [update()]) });
    await applySitePlan(d, 3, approver, reviewed);
    await expect(applySitePlan(d, 3, approver, reviewed)).rejects.toBeInstanceOf(StalePlanError);
    expect(d.writeUpdateRequest).toHaveBeenCalledTimes(1);
  });
});

describe('continueAfterUpdate', () => {
  const updated = { kind: 'openldr' as const, id: 'openldr', to: '0.1.16', ok: true, error: null };

  it('runs the rest of the plan and ends the updating revision applied', async () => {
    const { d, row } = deps({}, 'updating');
    const r = await continueAfterUpdate(d, 3, approver, reviewed, [updated]);
    expect(r.outcome).toBe('applied');
    expect(r.steps[0]).toEqual(updated);
    expect(r.steps).toHaveLength(4);
    expect(row().state).toBe('applied');
  });

  it('a permission approved for one plugin never covers another (Codex #707)', async () => {
    const { d, row } = deps({}, 'updating');
    const r = await continueAfterUpdate(d, 3, approver, { other: ['fhir:read'] }, [updated]);
    expect(r.outcome).toBe('failed');
    expect(r.steps[1]).toMatchObject({ kind: 'plugin', id: 'lab-bench', ok: false });
    expect(r.steps[1].error).toContain('permissions you were not shown');
    expect(d.install).not.toHaveBeenCalled();
    expect(row().state).toBe('failed');
  });

  it('an update step still in the difference means the site did not reach the version: it fails', async () => {
    const { d } = deps({ difference: vi.fn(async () => [{ kind: 'openldr', id: 'openldr', from: '0.1.15', to: '0.1.16', first: false, problem: null } as PlanStep]) }, 'updating');
    const r = await continueAfterUpdate(d, 3, approver, reviewed, [updated]);
    expect(r).toMatchObject({ outcome: 'failed', steps: [updated, { kind: 'openldr', ok: false, error: 'this site still does not run OpenLDR 0.1.16' }] });
  });
});

// Codex #840: a plan decision from Studio or the CLI announces itself, so its result goes at once.
describe('a plan decision announces itself', () => {
  it('apply and decline call decided once each, a refused decline does not', async () => {
    const decided = vi.fn(async () => undefined);
    const applied = deps({ decided });
    expect(finished(await applySitePlan(applied.d, 3, approver, reviewed)).outcome).toBe('applied');
    expect(decided).toHaveBeenCalledTimes(1);
    const declined = deps({ decided });
    await declineSitePlan(declined.d, 3, { id: 'u1', name: 'site-admin' });
    expect(decided).toHaveBeenCalledTimes(2);
    await expect(declineSitePlan(declined.d, 3, { id: 'u1', name: 'site-admin' })).rejects.toBeInstanceOf(StalePlanError);
    expect(decided).toHaveBeenCalledTimes(2);
  });

  it('an announcement that fails does not fail the decision', async () => {
    const d = deps({ decided: vi.fn(async () => { throw new Error('no database'); }) });
    expect((await declineSitePlan(d.d, 3, { id: 'u1', name: 'site-admin' })).outcome).toBe('declined');
  });
});
