// `openldr market registry list | add | set`: the marketplace sources Studio's Marketplace settings
// manage. add and set call the same bootstrap functions as POST and PUT /api/marketplace/registries.
import { createAppContext, createRegistry, updateRegistry, RegistryInputError, UnknownRegistryError } from '@openldr/bootstrap';
import { loadConfig } from '@openldr/config';
import { createRegistryStore, type RegistryRecord } from '@openldr/db';
import { cliActor } from './cli-actor';

interface JsonOpt { json: boolean }

function row(r: RegistryRecord): string {
  return `${r.id}\t${r.name}\t${r.kind}\t${r.location}\t${r.enabled ? 'on' : 'off'}`;
}

function emit(json: boolean, payload: unknown, human: string): void {
  process.stdout.write(json ? JSON.stringify(payload, null, 2) + '\n' : human + '\n');
}

export async function runMarketRegistryList(opts: JsonOpt): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    const regs = await createRegistryStore(ctx.internalDb).list();
    emit(opts.json, regs, regs.map(row).join('\n') || '(no registries)');
    return 0;
  } finally {
    await ctx.close();
  }
}

/** A local location is stored as typed. The server resolves a relative one against
 *  MARKETPLACE_LOCAL_REGISTRY_ROOT, not against the folder the CLI runs in. */
export async function runMarketRegistryAdd(
  opts: JsonOpt & { name: string; kind: string; location: string; disabled?: boolean },
): Promise<number> {
  const ctx = await createAppContext(loadConfig());
  try {
    let reg: RegistryRecord;
    try {
      reg = await createRegistry(ctx, cliActor(), {
        name: opts.name, kind: opts.kind, location: opts.location, ...(opts.disabled ? { enabled: false } : {}),
      });
    } catch (err) {
      if (!(err instanceof RegistryInputError)) throw err;
      process.stderr.write(`market registry add refused: ${err.message}\n`);
      return 1;
    }
    emit(opts.json, reg, row(reg));
    return 0;
  } finally {
    await ctx.close();
  }
}

/** Changes only the options given. `enabled` is the text "true" or "false". */
export async function runMarketRegistrySet(
  id: string,
  opts: JsonOpt & { name?: string; kind?: string; location?: string; enabled?: string },
): Promise<number> {
  if (opts.enabled !== undefined && opts.enabled !== 'true' && opts.enabled !== 'false') {
    process.stderr.write(`--enabled must be true or false (got "${opts.enabled}")\n`);
    return 1;
  }
  const patch = {
    ...(opts.name !== undefined ? { name: opts.name } : {}),
    ...(opts.kind !== undefined ? { kind: opts.kind } : {}),
    ...(opts.location !== undefined ? { location: opts.location } : {}),
    ...(opts.enabled !== undefined ? { enabled: opts.enabled === 'true' } : {}),
  };
  if (Object.keys(patch).length === 0) {
    process.stderr.write('market registry set refused: give at least one of --name, --kind, --location or --enabled.\n');
    return 1;
  }
  const ctx = await createAppContext(loadConfig());
  try {
    let reg: RegistryRecord;
    try {
      reg = await updateRegistry(ctx, cliActor(), id, patch);
    } catch (err) {
      if (err instanceof UnknownRegistryError) {
        process.stderr.write(`no registry with id ${id}. List them with "openldr market registry list".\n`);
        return 1;
      }
      if (!(err instanceof RegistryInputError)) throw err;
      process.stderr.write(`market registry set refused: ${err.message}\n`);
      return 1;
    }
    emit(opts.json, reg, row(reg));
    return 0;
  } finally {
    await ctx.close();
  }
}
