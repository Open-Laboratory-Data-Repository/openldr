import type { Bundle } from '@openldr/marketplace';
import type { InstallApproval, PluginRuntime } from '@openldr/plugins';
import type { ContentPackInstaller, ContentPackInstallResult } from './content-pack-install';
import type { InstallerCapabilities } from './content-pack-profile';
import type { FormArtifactInstaller } from './form-artifact-install';
import type { AuditActor } from './record-audit';

// Central management slice 2: one install call for the marketplace route, the CLI and a site plan,
// so all three install a bundle the same way. It takes only the stores it needs, because the CLI
// installs a plugin through a lighter context than the app context.

export interface InstallStores {
  plugins?: Pick<PluginRuntime, 'install'>;
  marketplaceForms?: Pick<FormArtifactInstaller, 'install'>;
  marketplacePacks?: Pick<ContentPackInstaller, 'install'>;
}

export interface InstallBundleOptions {
  actor: { id?: string | null; name: string };
  /** What the installer may grant a content pack. Required for a pack: a pack install without it is
   *  refused, because the pack installer would read a missing value as 'all'. Unused otherwise. */
  installerCapabilities?: InstallerCapabilities;
  /** For a plugin or a form: who approved, and the capabilities they acknowledged. */
  approval?: InstallApproval;
  auditActor?: AuditActor;
  sourceRef?: string;
}

export type InstallBundleResult =
  | { kind: 'plugin' | 'form-template'; id: string; version: string }
  | ({ kind: 'content-pack' } & ContentPackInstallResult);

/** Install one marketplace bundle by its type. A content pack's failed result comes back as it is. */
export async function installMarketplaceBundle(stores: InstallStores, bundle: Bundle, opts: InstallBundleOptions): Promise<InstallBundleResult> {
  const type = bundle.manifest.type;
  if (type === 'content-pack') {
    if (!stores.marketplacePacks) throw new Error('cannot install a content pack here');
    if (opts.installerCapabilities === undefined) throw new Error('a content pack install must say what the installer may grant');
    const result = await stores.marketplacePacks.install(bundle, {
      actor: { ...opts.actor, capabilities: opts.installerCapabilities },
      ...(opts.auditActor ? { auditActor: opts.auditActor } : {}),
      ...(opts.sourceRef ? { sourceRef: opts.sourceRef } : {}),
    });
    return { kind: 'content-pack', ...result };
  }
  if (type === 'form-template') {
    if (!stores.marketplaceForms) throw new Error('cannot install a form template here');
    const installed = await stores.marketplaceForms.install(bundle, {
      actor: opts.actor,
      approval: opts.approval,
      ...(opts.sourceRef ? { sourceRef: opts.sourceRef } : {}),
    });
    return { kind: 'form-template', id: installed.id, version: installed.version };
  }
  // Anything else is a plugin, as the route and the CLI have always treated it.
  if (!stores.plugins) throw new Error('cannot install a plugin here');
  const installed = await stores.plugins.install(bundle.wasm, bundle.raw, {
    publicKeyDer: bundle.publicKeyDer,
    actor: opts.actor,
    ui: bundle.ui,
    approval: opts.approval,
  });
  return { kind: 'plugin', id: installed.id, version: installed.version };
}
