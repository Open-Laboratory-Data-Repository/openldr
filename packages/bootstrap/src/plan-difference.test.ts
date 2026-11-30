import { describe, it, expect, vi } from 'vitest';
import type { SitePlan } from '@openldr/sync';
import { planDifference, type PlanDifferenceDeps } from './plan-difference';

function deps(over: Partial<PlanDifferenceDeps> = {}): PlanDifferenceDeps {
  return {
    listPlugins: async () => [],
    listPacks: async () => [],
    syncIntervalMinutes: async () => 15,
    updateCheckEnabled: async () => true,
    findBundle: vi.fn(async ({ id }: { id: string }) => ({
      manifest: { type: id === 'lab-profile' ? 'content-pack' : 'plugin', capabilities: id === 'lab-bench' ? ['fhir:read', 'fhir:write'] : [] },
    })),
    ...over,
  };
}
const plan = (over: Partial<SitePlan> = {}): SitePlan => ({ plugins: [], packs: [], settings: {}, ...over });

describe('planDifference', () => {
  it('nothing installed: one install step per plan entry, plugins before packs, with plugin capabilities', async () => {
    const steps = await planDifference(deps(), plan({
      plugins: [{ id: 'lab-bench', version: '0.6.7' }, { id: 'other', version: '1.0.0' }],
      packs: [{ id: 'lab-profile', version: '0.1.0' }],
    }));
    expect(steps).toEqual([
      { kind: 'plugin', id: 'lab-bench', from: null, to: '0.6.7', capabilities: ['fhir:read', 'fhir:write'], problem: null },
      { kind: 'plugin', id: 'other', from: null, to: '1.0.0', capabilities: [], problem: null },
      { kind: 'pack', id: 'lab-profile', from: null, to: '0.1.0', capabilities: [], problem: null },
    ]);
  });

  it('the same version gives no step; a different one gives a from/to step, older included', async () => {
    const d = deps({
      listPlugins: async () => [
        { id: 'lab-bench', version: '0.6.7', active: true },
        { id: 'old', version: '2.0.0', active: true },
        { id: 'old', version: '1.0.0', active: false },
      ],
    });
    const steps = await planDifference(d, plan({ plugins: [{ id: 'lab-bench', version: '0.6.7' }, { id: 'old', version: '1.0.0' }] }));
    expect(steps).toEqual([{ kind: 'plugin', id: 'old', from: '2.0.0', to: '1.0.0', capabilities: [], problem: null }]);
  });

  it('leaves alone what the site has and the plan does not name', async () => {
    const d = deps({
      listPlugins: async () => [{ id: 'local-only', version: '1.0.0', active: true }],
      listPacks: async () => [{ artifactId: 'local-pack', version: '1.0.0', status: 'installed' }],
    });
    expect(await planDifference(d, plan())).toEqual([]);
  });

  it('a pack at the same version whose last install failed gives a step', async () => {
    const d = deps({ listPacks: async () => [{ artifactId: 'lab-profile', version: '0.1.0', status: 'failed' }] });
    const steps = await planDifference(d, plan({ packs: [{ id: 'lab-profile', version: '0.1.0' }] }));
    expect(steps).toEqual([{ kind: 'pack', id: 'lab-profile', from: '0.1.0', to: '0.1.0', capabilities: [], problem: null }]);
  });

  it('a registry error becomes that step\'s problem, and the other steps still appear', async () => {
    const d = deps({
      findBundle: vi.fn(async ({ id }: { id: string }) => {
        if (id === 'missing') throw new Error('missing@9.9.9 is not in any enabled registry');
        if (id === 'too-new') throw new Error('too-new 2.0.0 needs CE >=0.1.20; this CE is 0.1.15');
        return { manifest: { capabilities: [] } };
      }),
    });
    const steps = await planDifference(d, plan({
      plugins: [{ id: 'missing', version: '9.9.9' }, { id: 'too-new', version: '2.0.0' }, { id: 'fine', version: '1.0.0' }],
    }));
    expect(steps.map((s) => [s.id, s.problem])).toEqual([
      ['missing', 'missing@9.9.9 is not in any enabled registry'],
      ['too-new', 'too-new 2.0.0 needs CE >=0.1.20; this CE is 0.1.15'],
      ['fine', null],
    ]);
  });

  it("a bundle of another type than the plan says is that step's problem (Codex Task 5 finding 1)", async () => {
    const d = deps({ findBundle: vi.fn(async ({ id }: { id: string }) => ({ manifest: { type: id === 'a-pack' ? 'content-pack' : 'plugin', capabilities: [] } })) });
    const steps = await planDifference(d, plan({ plugins: [{ id: 'a-pack', version: '1.0.0' }], packs: [{ id: 'a-plugin', version: '1.0.0' }] }));
    expect(steps.map((s) => [s.id, s.problem])).toEqual([
      ['a-pack', 'a-pack is a content-pack, not a plugin'],
      ['a-plugin', 'a-plugin is a plugin, not a content pack'],
    ]);
  });

  it('settings give a step only when different, after the packs', async () => {
    const steps = await planDifference(deps(), plan({
      packs: [{ id: 'lab-profile', version: '0.1.0' }],
      settings: { syncIntervalMinutes: 30, updateCheckEnabled: true },
    }));
    expect(steps.slice(1)).toEqual([{ kind: 'setting', id: 'syncIntervalMinutes', from: '15', to: '30', problem: null }]);
    const off = await planDifference(deps(), plan({ settings: { updateCheckEnabled: false } }));
    expect(off).toEqual([{ kind: 'setting', id: 'updateCheckEnabled', from: 'on', to: 'off', problem: null }]);
  });

  it('a failing read of what is installed throws: the difference cannot be known', async () => {
    await expect(planDifference(deps({ listPlugins: async () => { throw new Error('db down'); } }), plan())).rejects.toThrow('db down');
  });

  // Live check 2026-11-30: real manifests hold capability objects, which showed as none.
  it('shows the capability objects of a plugin as readable lines', async () => {
    const steps = await planDifference(deps({
      findBundle: async () => ({ manifest: { type: 'plugin', capabilities: [{ kind: 'host:db' }, { kind: 'emit-fhir', resourceTypes: ['Patient'] }] } }),
    }), plan({ plugins: [{ id: 'lab-bench', version: '0.6.2' }] }));
    expect((steps[0] as { capabilities: string[] }).capabilities).toEqual(['host:db', 'emit-fhir (resourceTypes: ["Patient"])']);
  });
});
