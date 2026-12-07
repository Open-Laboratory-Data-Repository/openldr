// `openldr terminology mapping add`: the CLI door to POST /api/terminology/terms/:system/:code/mappings.
// Both call bootstrap createTermMapping, so a facility mapping is refused (FAC0010), saved, and rebuilt
// the same way, and both record the same audit entry.
import { AppError } from '@openldr/core';
import { loadConfig } from '@openldr/config';
import { createAppContext, createTermMapping, isFacilityTarget, TermMappingInputError } from '@openldr/bootstrap';
import { cliActor } from './cli-actor';
import { redactError } from './redact-error';

export interface TermMappingAddOpts {
  toSystem: string;
  toCode: string;
  toDisplay?: string;
  /** One of the five map types, any case. SAME-AS when left out. */
  mapType?: string;
  relationship?: string;
  owner?: string;
  inactive?: boolean;
  /** Needed when a facility mapping would replace or change the code's active one. */
  force?: boolean;
  json: boolean;
}

export async function runTermMappingAdd(system: string, code: string, opts: TermMappingAddOpts): Promise<number> {
  const body = {
    toSystem: opts.toSystem, toCode: opts.toCode,
    ...(opts.toDisplay !== undefined ? { toDisplay: opts.toDisplay } : {}),
    mapType: (opts.mapType ?? 'SAME-AS').toUpperCase(),
    ...(opts.relationship !== undefined ? { relationship: opts.relationship } : {}),
    ...(opts.owner !== undefined ? { owner: opts.owner } : {}),
    isActive: !opts.inactive,
  };
  const ctx = await createAppContext(loadConfig());
  try {
    // A facility mapping goes through saveExclusive, which deactivates the code's active facility
    // mapping, or rewrites it when it names the same target (terminology-admin-store.ts). --force
    // confirms that. The route is unchanged.
    if (isFacilityTarget(body) && !opts.force) {
      const active = (await ctx.terminology.admin.termMappings.listOutgoing(system, code))
        .filter((m) => m.isActive && isFacilityTarget(m) && m.mapType === 'SAME-AS');
      if (active.length > 0) {
        process.stderr.write(`terminology mapping add refused: ${system}|${code} already has an active facility mapping `
          + `(${active.map((m) => `${m.id} to ${m.toCode}`).join(', ')}). This mapping would replace or change it. Run it again with --force.\n`);
        return 1;
      }
    }
    const created = await createTermMapping(ctx, cliActor(), system, code, body);
    if (opts.json) {
      // The route's response shape. What a facility mapping replaced is in the audit entry.
      process.stdout.write(JSON.stringify({ mapping: created.mapping, draftCreated: created.draftCreated }, null, 2) + '\n');
    } else {
      const lines = [`added mapping ${created.mapping.id}: ${system}|${code} ${body.mapType} ${opts.toSystem}|${opts.toCode}`];
      for (const id of created.superseded) lines.push(`replaced active mapping ${id}`);
      if (created.draftCreated) lines.push('the source term was not in its system, so it was added as a draft');
      process.stdout.write(lines.join('\n') + '\n');
    }
    return 0;
  } catch (err) {
    if (err instanceof TermMappingInputError) {
      process.stderr.write(`terminology mapping add refused: ${err.message}\n`);
      return 1;
    }
    if (err instanceof AppError) {
      process.stderr.write(`terminology mapping add refused (${err.code}): ${err.message}\n`);
      return 1;
    }
    process.stderr.write(`terminology mapping add failed: ${redactError(err)}\n`);
    return 1;
  } finally {
    await ctx.close();
  }
}
