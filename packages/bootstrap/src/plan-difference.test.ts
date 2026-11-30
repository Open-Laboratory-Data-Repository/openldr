import { describe, it, expect, vi } from 'vitest';
import type { SitePlan } from '@openldr/sync';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planDifference, updateSupport, type PlanDifferenceDeps } from './plan-difference';

function deps(over: Partial<PlanDifferenceDeps> = {}): PlanDifferenceDeps {
  return {
    listPlugins: async () => [],
    listPacks: async () => [],
    syncIntervalMinutes: async () => 15,
    updateCheckEnabled: async () => true,
    runningVersion: '0.1.15',
    updateSupport: () => null,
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

  // Central management slice 4: the OpenLDR version the site should run.
  describe('the OpenLDR update step', () => {
    it('the same version gives no step; a newer one gives a step at the end', async () => {
      expect(await planDifference(deps(), plan({ openldrVersion: '0.1.15' }))).toEqual([]);
      const steps = await planDifference(deps(), plan({ plugins: [{ id: 'other', version: '1.0.0' }], openldrVersion: '0.1.16' }));
      expect(steps.map((s) => s.kind)).toEqual(['plugin', 'openldr']);
      expect(steps[1]).toEqual({ kind: 'openldr', id: 'openldr', from: '0.1.15', to: '0.1.16', first: false, problem: null });
    });

    it('an older version is a step with a problem: a plan never moves OpenLDR back', async () => {
      const [s] = await planDifference(deps(), plan({ openldrVersion: '0.1.14' }));
      expect(s).toMatchObject({ kind: 'openldr', from: '0.1.15', to: '0.1.14', problem: 'A plan never moves OpenLDR back: this site runs 0.1.15 and the plan names 0.1.14.' });
    });

    it('an install that cannot update itself says why', async () => {
      const why = 'This server runs in Docker. Update it by hand, as the upgrading guide says.';
      const [s] = await planDifference(deps({ updateSupport: () => why }), plan({ openldrVersion: '0.1.16' }));
      expect(s).toMatchObject({ kind: 'openldr', problem: why });
    });

    it('a running version that is not a plain version cannot update', async () => {
      const [s] = await planDifference(deps({ runningVersion: '0.1.16-dev' }), plan({ openldrVersion: '0.1.16' }));
      expect(s).toMatchObject({ kind: 'openldr', problem: 'This copy runs from source code. Update it with git.' });
    });

    it('a plugin the running version cannot have, but the plan version can, makes the update go first', async () => {
      // Not listed for 0.1.15 at all, listed for 0.1.16.
      const findBundle = vi.fn(async ({ id }: { id: string }, ce?: string) => {
        if (id === 'lab-bench' && ce !== '0.1.16') throw new Error('lab-bench@0.7.0 was not found in any enabled registry');
        return { manifest: { type: 'plugin', capabilities: ['fhir:read'] } };
      });
      const steps = await planDifference(deps({ findBundle }), plan({ plugins: [{ id: 'lab-bench', version: '0.7.0' }], openldrVersion: '0.1.16' }));
      expect(steps.map((s) => s.kind)).toEqual(['openldr', 'plugin']);
      expect(steps[0]).toMatchObject({ first: true, problem: null });
      expect(steps[1]).toMatchObject({ id: 'lab-bench', problem: null, capabilities: ['fhir:read'], afterUpdate: true });
    });

    // The real registry refuses a bundle whose range leaves out the OpenLDR it is asked for, with
    // this wording (marketplace-registries.ts). Codex Task 4 finding 2: test that path, not a mock.
    const registryRefusal = (ce: string) => new Error(`lab-bench 0.7.0 needs CE >=0.1.16; this CE is ${ce}`);

    it('a plugin the registry refuses for the running version, but gives for the plan version, waits for the update', async () => {
      const findBundle = vi.fn(async (_s: { id: string }, ce?: string) => {
        if (ce !== '0.1.16') throw registryRefusal(ce ?? '0.1.15');
        return { manifest: { type: 'plugin', capabilities: [] } };
      });
      const steps = await planDifference(deps({ findBundle }), plan({ plugins: [{ id: 'lab-bench', version: '0.7.0' }], openldrVersion: '0.1.16' }));
      expect(steps.map((s) => s.kind)).toEqual(['openldr', 'plugin']);
      expect(steps[1]).toMatchObject({ problem: null, afterUpdate: true });
    });

    it('with no update in the plan, such a plugin shows the registry\'s reason', async () => {
      const findBundle = vi.fn(async () => { throw registryRefusal('0.1.15'); });
      const [s] = await planDifference(deps({ findBundle }), plan({ plugins: [{ id: 'lab-bench', version: '0.7.0' }] }));
      expect(s.problem).toBe('lab-bench 0.7.0 needs CE >=0.1.16; this CE is 0.1.15');
      expect(findBundle).toHaveBeenCalledTimes(1);
    });

    it('a plugin the plan version cannot have either keeps the first reason', async () => {
      const findBundle = vi.fn(async (_s: { id: string }, ce?: string) => { throw registryRefusal(ce ?? '0.1.15'); });
      const steps = await planDifference(deps({ findBundle }), plan({ plugins: [{ id: 'lab-bench', version: '0.7.0' }], openldrVersion: '0.1.16' }));
      expect(steps.map((s) => s.kind)).toEqual(['plugin', 'openldr']);
      expect(steps[0].problem).toBe('lab-bench 0.7.0 needs CE >=0.1.16; this CE is 0.1.15');
    });
  });
});

describe('updateSupport', () => {
  it('only a desktop or launcher install running from a release, with its data folder known, can update', () => {
    const ok = { OPENLDR_INSTALL_KIND: 'desktop' as const, OPENLDR_DATA_DIR: '/d', OPENLDR_RELEASE_DIR: '/r' };
    expect(updateSupport(ok)).toBeNull();
    expect(updateSupport({ ...ok, OPENLDR_INSTALL_KIND: 'launcher' })).toBeNull();
    expect(updateSupport({ ...ok, OPENLDR_RELEASE_DIR: undefined })).toBe('This copy runs from source code. Update it with git.');
    expect(updateSupport({ ...ok, OPENLDR_DATA_DIR: undefined })).toBe('This server cannot restart itself.');
  });
});

// Central management slice 5: a Docker server updates itself only while its self-update helper beats.
describe('updateSupport for a Docker server', () => {
  const OFF = 'Self-update is off on this server. Turn it on with install.sh --self-update, or update by hand as the upgrading guide says.';
  const STALE = 'The self-update helper on this server is not running.';
  const now = new Date('2026-11-30T18:00:00.000Z');
  const dataDir = () => mkdtempSync(join(tmpdir(), 'openldr-heartbeat-'));
  const beat = (dir: string, at: string, version = '0.1.16') => {
    mkdirSync(join(dir, 'update'), { recursive: true });
    writeFileSync(join(dir, 'update', 'updater.json'), JSON.stringify({ version, at }));
  };
  const server = (dir: string | undefined) => ({ OPENLDR_INSTALL_KIND: 'server' as const, OPENLDR_DATA_DIR: dir, OPENLDR_RELEASE_DIR: undefined });

  it('with no data folder or no heartbeat, self-update is off', () => {
    expect(updateSupport(server(undefined), now)).toBe(OFF);
    expect(updateSupport(server(dataDir()), now)).toBe(OFF);
  });

  it('a heartbeat under 3 minutes old means the helper can run the update', () => {
    const d = dataDir();
    beat(d, '2026-11-30T17:58:00.000Z');
    expect(updateSupport(server(d), now)).toBeNull();
  });

  it('a heartbeat over 3 minutes old means the helper is not running', () => {
    const d = dataDir();
    beat(d, '2026-11-30T17:56:00.000Z');
    expect(updateSupport(server(d), now)).toBe(STALE);
  });

  it('fresh means under 3 minutes: 179999 ms counts, 180000 ms does not (Codex #767)', () => {
    const d = dataDir();
    beat(d, new Date(now.getTime() - 179_999).toISOString());
    expect(updateSupport(server(d), now)).toBeNull();
    beat(d, new Date(now.getTime() - 180_000).toISOString());
    expect(updateSupport(server(d), now)).toBe(STALE);
  });

  it('a heartbeat that does not read counts as none', () => {
    const d = dataDir();
    beat(d, 'not a date');
    expect(updateSupport(server(d), now)).toBe(OFF);
    beat(d, '2026-11-30T17:59:00.000Z', '../0.1.16');
    expect(updateSupport(server(d), now)).toBe(OFF);
  });
});

