import { describe, it, expect, vi } from 'vitest';
import type { Bundle } from '@openldr/marketplace';
import { installMarketplaceBundle } from './marketplace-install';

const bundleOf = (type: string): Bundle => ({
  manifest: { id: `${type}-x`, version: '1.0.0', type, capabilities: ['fhir:read'] },
  raw: { raw: true },
  wasm: new Uint8Array([1]),
  publicKeyDer: new Uint8Array([2]),
  ui: new Uint8Array([3]),
} as unknown as Bundle);

function stores() {
  return {
    plugins: { install: vi.fn(async () => ({ id: 'plugin-x', version: '1.0.0' })) },
    marketplaceForms: { install: vi.fn(async () => ({ id: 'form-template-x', version: '1.0.0', targetFormId: 'f1' })) },
    marketplacePacks: { install: vi.fn(async () => ({ id: 'content-pack-x', version: '1.0.0', status: 'installed' as const })) },
  };
}
const actor = { id: 'u1', name: 'cm-admin' };
const approval = { approvedBy: 'cm-admin', acknowledgedCapabilities: ['fhir:read'] as never[] };

describe('installMarketplaceBundle', () => {
  it('installs a plugin with its wasm, public key, ui and approval', async () => {
    const s = stores();
    const r = await installMarketplaceBundle(s as never, bundleOf('plugin'), { actor, approval });
    expect(s.plugins.install).toHaveBeenCalledWith(new Uint8Array([1]), { raw: true }, {
      publicKeyDer: new Uint8Array([2]), actor, ui: new Uint8Array([3]), approval,
    });
    expect(r).toEqual({ kind: 'plugin', id: 'plugin-x', version: '1.0.0' });
  });

  it('installs a form template with its approval and source ref', async () => {
    const s = stores();
    const r = await installMarketplaceBundle(s as never, bundleOf('form-template'), { actor, approval, sourceRef: 'reg::form' });
    expect(s.marketplaceForms.install).toHaveBeenCalledWith(expect.anything(), { actor, approval, sourceRef: 'reg::form' });
    expect(r).toEqual({ kind: 'form-template', id: 'form-template-x', version: '1.0.0' });
  });

  it("installs a content pack with the installer's capabilities", async () => {
    const s = stores();
    const r = await installMarketplaceBundle(s as never, bundleOf('content-pack'), { actor, installerCapabilities: ['roles.manage'], sourceRef: 'reg::pack' });
    expect(s.marketplacePacks.install).toHaveBeenCalledWith(expect.anything(), {
      actor: { ...actor, capabilities: ['roles.manage'] }, sourceRef: 'reg::pack',
    });
    expect(r).toEqual({ kind: 'content-pack', id: 'content-pack-x', version: '1.0.0', status: 'installed' });
  });

  it("returns a pack's failed result as it is", async () => {
    const s = stores();
    s.marketplacePacks.install.mockResolvedValueOnce({ id: 'content-pack-x', version: '1.0.0', status: 'failed', failedStep: 2, error: 'boom' } as never);
    const r = await installMarketplaceBundle(s as never, bundleOf('content-pack'), { actor, installerCapabilities: 'all' });
    expect(r).toEqual({ kind: 'content-pack', id: 'content-pack-x', version: '1.0.0', status: 'failed', failedStep: 2, error: 'boom' });
  });

  it('passes the audit actor to a pack when given', async () => {
    const s = stores();
    const auditActor = { type: 'cli', id: null, name: 'fred' } as never;
    await installMarketplaceBundle(s as never, bundleOf('content-pack'), { actor, installerCapabilities: 'all', auditActor });
    expect(s.marketplacePacks.install).toHaveBeenCalledWith(expect.anything(), { actor: { ...actor, capabilities: 'all' }, auditActor });
  });

  it('refuses a content pack when the installer capabilities were not given, before touching the store', async () => {
    const s = stores();
    await expect(installMarketplaceBundle(s as never, bundleOf('content-pack'), { actor })).rejects.toThrow(/what the installer may grant/);
    expect(s.marketplacePacks.install).not.toHaveBeenCalled();
  });

  it('says so when the store for that kind is missing', async () => {
    await expect(installMarketplaceBundle({} as never, bundleOf('content-pack'), { actor, installerCapabilities: 'all' })).rejects.toThrow(/content pack/);
  });
});
