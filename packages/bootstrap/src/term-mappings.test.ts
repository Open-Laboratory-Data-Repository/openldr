import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FACILITY_REGISTRY_SYSTEM } from '@openldr/db';

const mocks = vi.hoisted(() => ({ recordAuditEvent: vi.fn() }));
vi.mock('./record-audit', () => ({ recordAuditEvent: mocks.recordAuditEvent }));

import { createTermMapping, TermMappingInputError } from './term-mappings';
import { TEST_CATALOG_SYSTEM } from './test-catalog';

const ACTOR = { actorType: 'cli' as const, actorId: 'u-1', actorName: 'tester' };
const MAPPING = { id: 'map-1' };

function fakeCtx() {
  const create = vi.fn(async () => ({ mapping: MAPPING, draftCreated: false }));
  const saveExclusive = vi.fn(async () => ({ mapping: MAPPING, draftCreated: true, superseded: ['map-0'] }));
  const enqueue = vi.fn(async () => undefined);
  const requestRebuild = vi.fn(async () => undefined);
  const error = vi.fn();
  const ctx = {
    terminology: { admin: { termMappings: { create, saveExclusive } } },
    facilityJobs: { enqueue },
    testMapping: { requestRebuild },
    audit: {},
    logger: { error },
  };
  return { ctx: ctx as unknown as Parameters<typeof createTermMapping>[0], create, saveExclusive, enqueue, requestRebuild, error };
}

describe('createTermMapping', () => {
  beforeEach(() => { mocks.recordAuditEvent.mockReset(); });

  it('creates a general mapping, audits it as the actor, and leaves the facility and test maps alone', async () => {
    const f = fakeCtx();
    const out = await createTermMapping(f.ctx, ACTOR, 'http://loinc.org', '1-8', { toSystem: 'http://snomed.info/sct', toCode: '123', mapType: 'SAME-AS', isActive: true });
    expect(out).toEqual({ mapping: MAPPING, draftCreated: false, superseded: [] });
    expect(f.create).toHaveBeenCalledWith({
      fromSystem: 'http://loinc.org', fromCode: '1-8', toSystem: 'http://snomed.info/sct', toCode: '123', toDisplay: null, mapType: 'SAME-AS', isActive: true,
    });
    expect(f.saveExclusive).not.toHaveBeenCalled();
    expect(f.enqueue).not.toHaveBeenCalled();
    expect(f.requestRebuild).not.toHaveBeenCalled();
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(f.ctx, ACTOR, {
      action: 'term_mapping.create', entityType: 'term_mapping', entityId: 'map-1', before: null, after: MAPPING,
      metadata: { draftCreated: false, superseded: [] },
    });
  });

  it('saves a facility mapping exclusively, queues the facility rebuild, and names what it superseded', async () => {
    const f = fakeCtx();
    const out = await createTermMapping(f.ctx, ACTOR, 'urn:observed', 'Clinic A', { toSystem: FACILITY_REGISTRY_SYSTEM, toCode: 'F1', mapType: 'SAME-AS', isActive: true });
    expect(out.superseded).toEqual(['map-0']);
    expect(f.create).not.toHaveBeenCalled();
    expect(f.enqueue).toHaveBeenCalledWith({ kind: 'facility-map-rebuild', requestedBy: 'u-1' });
    expect(mocks.recordAuditEvent.mock.calls[0][2]).toMatchObject({ metadata: { draftCreated: true, superseded: ['map-0'] } });
  });

  it('still audits when the facility rebuild cannot be queued, and logs it', async () => {
    const f = fakeCtx();
    f.enqueue.mockRejectedValue(new Error('down'));
    await createTermMapping(f.ctx, ACTOR, 'urn:observed', 'Clinic A', { toSystem: FACILITY_REGISTRY_SYSTEM, toCode: 'F1', mapType: 'SAME-AS', isActive: true });
    expect(f.error).toHaveBeenCalled();
    expect(mocks.recordAuditEvent).toHaveBeenCalled();
  });

  it('refuses a facility mapping that is not SAME-AS with the coded FAC0010, before writing', async () => {
    const f = fakeCtx();
    await expect(createTermMapping(f.ctx, ACTOR, 'urn:observed', 'Clinic A', { toSystem: FACILITY_REGISTRY_SYSTEM, toCode: 'F1', mapType: 'RELATED-TO', isActive: true }))
      .rejects.toMatchObject({ code: 'FAC0010' });
    expect(f.saveExclusive).not.toHaveBeenCalled();
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
  });

  it('asks for a test map rebuild when the mapping points into the test catalog', async () => {
    const f = fakeCtx();
    await createTermMapping(f.ctx, ACTOR, 'urn:lims', 'HB', { toSystem: TEST_CATALOG_SYSTEM, toCode: 'HGB', mapType: 'SAME-AS', isActive: true });
    expect(f.requestRebuild).toHaveBeenCalledTimes(1);
  });

  it('refuses a malformed body with the reason, before writing', async () => {
    const f = fakeCtx();
    await expect(createTermMapping(f.ctx, ACTOR, 's', 'c', { toSystem: 's2', toCode: '', mapType: 'SAME-AS', isActive: true }))
      .rejects.toBeInstanceOf(TermMappingInputError);
    await expect(createTermMapping(f.ctx, ACTOR, 's', 'c', { toSystem: 's2', toCode: 'x', mapType: 'SIMILAR', isActive: true }))
      .rejects.toBeInstanceOf(TermMappingInputError);
    expect(f.create).not.toHaveBeenCalled();
  });
});
