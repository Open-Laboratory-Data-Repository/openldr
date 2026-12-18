// Adding a term mapping. POST /api/terminology/terms/:system/:code/mappings and
// `openldr terminology mapping add` both call createTermMapping, so they refuse the same input, write
// the same way, and record the same audit entry.
import { z } from 'zod';
import { appError, type Logger } from '@openldr/core';
import type { Kysely } from 'kysely';
import {
  createFacilityRegisterSourceStore, FACILITY_REGISTRY_SYSTEM,
  type FacilityJobStore, type InternalSchema, type TermMapping, type TerminologyAdminStore,
} from '@openldr/db';
import type { AuditStore } from '@openldr/audit';
import { recordAuditEvent, type AuditActor } from './record-audit';
import { mappingTouchesTestMap, type TestMapping } from './test-mapping';

export const MAP_TYPES = ['SAME-AS', 'NARROWER-THAN', 'BROADER-THAN', 'RELATED-TO', 'UNMAPPED-FROM'] as const;

/** The body of a new mapping. The route's schema; the CLI builds the same object from its flags. */
export const termMappingInputSchema = z.object({
  toSystem: z.string().min(1), toCode: z.string().min(1), toDisplay: z.string().nullish(),
  mapType: z.enum(MAP_TYPES),
  relationship: z.string().nullish(), owner: z.string().nullish(), isActive: z.boolean(),
});
export type TermMappingBody = z.infer<typeof termMappingInputSchema>;

export class TermMappingInputError extends Error {
  constructor(message: string) { super(message); this.name = 'TermMappingInputError'; }
}

/** A mapping onto the facility registry. Only these change what an observed facility resolves to. */
export function isFacilityTarget(input: { toSystem: string }): boolean {
  return input.toSystem === FACILITY_REGISTRY_SYSTEM;
}

/**
 * The facility resolver (facility-reconcile.ts) resolves only through map_type SAME-AS. Any other type
 * onto a registry facility would be stored, listed, and then resolve to nothing, so it is refused with
 * the coded FAC0010. Written as "anything not exactly SAME-AS", so a new map type is refused too.
 */
export function assertFacilityMappingSemantic(input: { toSystem: string; mapType: string }): void {
  if (!isFacilityTarget(input)) return;
  if (input.mapType !== 'SAME-AS') {
    throw appError('FAC0010', {
      message: `facility resolution requires map_type SAME-AS, got ${input.mapType}`,
      details: { toSystem: input.toSystem, mapType: input.mapType },
    });
  }
}

/**
 * Facility mappings target only FACILITY_REGISTRY_SYSTEM (decided 2026-08-06, commit 6cdb17451). A
 * mapping onto a facility register's own URL still resolves through the national route, so mappings
 * saved before that decision keep working, but a new one is refused with FAC0011. A deactivated
 * register is refused too: its rows keep its URL, so a mapping onto it would resolve the same way.
 */
export async function assertNotFacilityRegisterTarget(internalDb: Kysely<InternalSchema>, input: { toSystem: string }): Promise<void> {
  if (isFacilityTarget(input)) return;
  const register = await createFacilityRegisterSourceStore(internalDb).getByUrl(input.toSystem);
  if (!register) return;
  throw appError('FAC0011', {
    message: `${input.toSystem} is a facility register, not a mapping target. Map onto ${FACILITY_REGISTRY_SYSTEM} with the facility's code instead.`,
    details: { toSystem: input.toSystem, registrySystem: FACILITY_REGISTRY_SYSTEM },
  });
}

export interface TermMappingWriteContext {
  terminology: { admin: Pick<TerminologyAdminStore, 'termMappings'> };
  facilityJobs: Pick<FacilityJobStore, 'enqueue'>;
  testMapping: Pick<TestMapping, 'requestRebuild'>;
  audit: AuditStore;
  logger: Logger;
  internalDb: Kysely<InternalSchema>;
}

/**
 * Adds a mapping from fromSystem|fromCode. A facility mapping replaces the code's active one
 * (saveExclusive) and queues a facility-map-rebuild job. A mapping into the test catalog asks for a
 * test map rebuild. `superseded` names the rows a facility mapping deactivated, for the audit entry.
 */
export async function createTermMapping(
  ctx: TermMappingWriteContext, actor: AuditActor, fromSystem: string, fromCode: string, body: unknown,
): Promise<{ mapping: TermMapping; draftCreated: boolean; superseded: string[] }> {
  const parsed = termMappingInputSchema.safeParse(body);
  if (!parsed.success) throw new TermMappingInputError(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  const data = parsed.data;
  assertFacilityMappingSemantic(data);
  await assertNotFacilityRegisterTarget(ctx.internalDb, data);
  const input = { fromSystem, fromCode, ...data, toDisplay: data.toDisplay ?? null };
  const admin = ctx.terminology.admin;
  const created = isFacilityTarget(data)
    ? await admin.termMappings.saveExclusive(input)
    : { ...await admin.termMappings.create(input), superseded: [] as string[] };
  // A facility mapping makes the report-facing facility dimension stale. The rebuild is queued, not run
  // here: it talks to the external warehouse, and a saved mapping must not fail because that hiccuped.
  // A lost enqueue leaves the dimension stale, so it is logged, and the audit below still runs.
  if (isFacilityTarget(data)) {
    try {
      await ctx.facilityJobs.enqueue({ kind: 'facility-map-rebuild', requestedBy: actor.actorId });
    } catch (err) {
      ctx.logger.error({ err, mappingId: created.mapping.id }, 'failed to enqueue a facility-map-rebuild job after saving a facility mapping');
    }
  }
  // Test mapping spec 4.3: a mapping into the catalog, or a catalog test's LOINC link, changes test_map.
  if (mappingTouchesTestMap(fromSystem, data.toSystem)) void ctx.testMapping.requestRebuild();
  await recordAuditEvent(ctx, actor, {
    action: 'term_mapping.create', entityType: 'term_mapping', entityId: created.mapping.id, before: null, after: created.mapping,
    metadata: { draftCreated: created.draftCreated, superseded: created.superseded },
  });
  return created;
}
