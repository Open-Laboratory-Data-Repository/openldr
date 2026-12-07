import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ createAppContext: vi.fn(), recordAuditEvent: vi.fn() }));

vi.mock('@openldr/config', () => ({ loadConfig: vi.fn(() => ({ config: true })) }));
vi.mock('../../bootstrap/src/record-audit', () => ({ recordAuditEvent: mocks.recordAuditEvent }));
// createTermMapping runs for real. Only the app context is supplied.
vi.mock('@openldr/bootstrap', async () => ({
  ...await import('../../bootstrap/src/term-mappings'),
  createAppContext: mocks.createAppContext,
}));

import { FACILITY_REGISTRY_SYSTEM } from '@openldr/db';
import { runTermMappingAdd } from './terminology-mapping';

describe('openldr terminology mapping add', () => {
  let out: string;
  let err: string;
  let create: ReturnType<typeof vi.fn>;
  let saveExclusive: ReturnType<typeof vi.fn>;
  let listOutgoing: ReturnType<typeof vi.fn>;
  const close = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    out = '';
    err = '';
    create = vi.fn(async (input: Record<string, unknown>) => ({ mapping: { id: 'map-1', ...input }, draftCreated: false }));
    saveExclusive = vi.fn(async (input: Record<string, unknown>) => ({ mapping: { id: 'map-2', ...input }, draftCreated: false, superseded: ['map-0'] }));
    listOutgoing = vi.fn(async () => []);
    mocks.createAppContext.mockResolvedValue({
      terminology: { admin: { termMappings: { create, saveExclusive, listOutgoing } } },
      facilityJobs: { enqueue: vi.fn() },
      testMapping: { requestRebuild: vi.fn() },
      audit: {},
      logger: { error: vi.fn() },
      close,
    });
    vi.spyOn(process.stdout, 'write').mockImplementation((s) => { out += String(s); return true; });
    vi.spyOn(process.stderr, 'write').mockImplementation((s) => { err += String(s); return true; });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('adds a SAME-AS mapping by default, active, and audits it as the CLI actor', async () => {
    expect(await runTermMappingAdd('http://loinc.org', '718-7', { toSystem: 'http://snomed.info/sct', toCode: '104142005', json: false })).toBe(0);
    expect(create).toHaveBeenCalledWith({
      fromSystem: 'http://loinc.org', fromCode: '718-7', toSystem: 'http://snomed.info/sct', toCode: '104142005', toDisplay: null, mapType: 'SAME-AS', isActive: true,
    });
    expect(out).toBe('added mapping map-1: http://loinc.org|718-7 SAME-AS http://snomed.info/sct|104142005\n');
    expect(mocks.recordAuditEvent.mock.calls[0][1]).toMatchObject({ actorType: 'cli' });
    expect(mocks.recordAuditEvent.mock.calls[0][2]).toMatchObject({ action: 'term_mapping.create', entityId: 'map-1' });
    expect(close).toHaveBeenCalled();
  });

  it('passes the optional fields and --inactive, and prints JSON in the route shape', async () => {
    expect(await runTermMappingAdd('s', 'c', {
      toSystem: 't', toCode: 'x', toDisplay: 'X', mapType: 'narrower-than', relationship: 'r', owner: 'o', inactive: true, json: true,
    })).toBe(0);
    expect(create.mock.calls[0][0]).toMatchObject({ toDisplay: 'X', mapType: 'NARROWER-THAN', relationship: 'r', owner: 'o', isActive: false });
    expect(Object.keys(JSON.parse(out))).toEqual(['mapping', 'draftCreated']);
  });

  it('adds a first facility mapping without --force', async () => {
    expect(await runTermMappingAdd('urn:observed', 'Clinic A', { toSystem: FACILITY_REGISTRY_SYSTEM, toCode: 'F1', json: false })).toBe(0);
    expect(listOutgoing).toHaveBeenCalledWith('urn:observed', 'Clinic A');
    expect(saveExclusive).toHaveBeenCalled();
  });

  it('refuses without --force a facility mapping that would replace or rewrite an active one, and writes nothing', async () => {
    listOutgoing.mockResolvedValue([
      { id: 'map-0', toSystem: FACILITY_REGISTRY_SYSTEM, toCode: 'F0', mapType: 'SAME-AS', isActive: true },
      { id: 'map-9', toSystem: FACILITY_REGISTRY_SYSTEM, toCode: 'F9', mapType: 'SAME-AS', isActive: false },
      { id: 'map-8', toSystem: 'http://other', toCode: 'X', mapType: 'SAME-AS', isActive: true },
    ]);
    expect(await runTermMappingAdd('urn:observed', 'Clinic A', { toSystem: FACILITY_REGISTRY_SYSTEM, toCode: 'F1', inactive: true, json: false })).toBe(1);
    expect(err).toBe('terminology mapping add refused: urn:observed|Clinic A already has an active facility mapping (map-0 to F0). '
      + 'This mapping would replace or change it. Run it again with --force.\n');
    expect(saveExclusive).not.toHaveBeenCalled();
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
  });

  it('says what a facility mapping replaced, with --force', async () => {
    listOutgoing.mockResolvedValue([{ id: 'map-0', toSystem: FACILITY_REGISTRY_SYSTEM, toCode: 'F0', mapType: 'SAME-AS', isActive: true }]);
    expect(await runTermMappingAdd('urn:observed', 'Clinic A', { toSystem: FACILITY_REGISTRY_SYSTEM, toCode: 'F1', force: true, json: false })).toBe(0);
    expect(saveExclusive).toHaveBeenCalled();
    expect(out).toContain('replaced active mapping map-0\n');
  });

  it('refuses a facility mapping that is not SAME-AS, with FAC0010, and writes nothing', async () => {
    expect(await runTermMappingAdd('urn:observed', 'Clinic A', { toSystem: FACILITY_REGISTRY_SYSTEM, toCode: 'F1', mapType: 'RELATED-TO', json: false })).toBe(1);
    expect(err).toBe('terminology mapping add refused (FAC0010): facility resolution requires map_type SAME-AS, got RELATED-TO\n');
    expect(saveExclusive).not.toHaveBeenCalled();
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
  });

  it('refuses an unknown map type with the reason', async () => {
    expect(await runTermMappingAdd('s', 'c', { toSystem: 't', toCode: 'x', mapType: 'SIMILAR', json: false })).toBe(1);
    expect(err).toMatch(/^terminology mapping add refused: mapType: /);
    expect(create).not.toHaveBeenCalled();
  });
});
