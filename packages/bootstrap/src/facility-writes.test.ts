import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleForms } from '@openldr/forms';

const mocks = vi.hoisted(() => ({ projectRegistryRows: vi.fn(async () => true) }));
vi.mock('./facility-reconcile', () => ({ projectRegistryRows: mocks.projectRegistryRows }));
// Every level, status and country counts as canonical here; the refusal itself is pinned by the
// route tests against the real resolver.
vi.mock('./facility-controlled-fields', () => ({
  CONTROLLED_FIELDS: ['level', 'status', 'country'],
  resolveControlledFields: async () => ({
    mapped: { level: new Map(), status: new Map(), country: new Map() },
    unmapped: { level: [], status: [], country: [] },
  }),
}));

import { changeFacilityFields, createFacility } from './facility-writes';

const FORM = sampleForms.find((f) => (f as { targetPages?: string[] }).targetPages?.includes('facilities'))!;
const STORED = {
  id: 'fac-1', facilitySystem: 'urn:tz:hfr', facilityCode: 'X1', name: 'Pemba', country: 'TZ', zone: 'Z', district: 'D',
  source: 'import' as const, extras: { owner: 'MoH' },
};

function deps(overrides: Record<string, unknown> = {}) {
  const facilityRegistry = {
    insert: vi.fn(async (rec: Record<string, unknown>): Promise<unknown> => rec),
    patch: vi.fn(async (_id: string, change: { set?: Record<string, unknown> }): Promise<unknown> => ({ before: STORED, after: { ...STORED, ...change.set } })),
    get: vi.fn(async () => STORED),
    upsert: vi.fn(),
  };
  const enqueue = vi.fn(async () => ({ job: null, coalesced: false }));
  const ctx = {
    facilityRegistry,
    forms: { get: vi.fn(async (id: string) => (id === 'form-1' ? { schema: FORM, targetPages: ['facilities'] } : undefined)) },
    facilityJobs: { enqueue },
    internalDb: {},
    logger: { error: vi.fn() },
    terminology: { admin: {} },
    ...overrides,
  };
  const registerSources = { getByUrl: vi.fn(async (url: string): Promise<unknown> => (url === 'urn:tz:hfr' ? { url, active: true } : undefined)) };
  return { d: { ctx: ctx as never, registerSources: registerSources as never, requestedBy: 'tester' }, facilityRegistry, enqueue };
}

describe('changeFacilityFields', () => {
  beforeEach(() => { mocks.projectRegistryRows.mockClear(); });

  it('sends only the named fields: a column, an extra, and a clear', async () => {
    const { d, facilityRegistry, enqueue } = deps();
    const out = await changeFacilityFields(d, 'fac-1', { formSchemaId: 'form-1', answers: { 'fld-fac-name': 'Pemba Hospital' }, clear: ['fld-fac-region'] });
    expect(out).toMatchObject({ ok: true, facility: { name: 'Pemba Hospital', district: 'D' }, projection: 'ok' });
    expect(facilityRegistry.patch).toHaveBeenCalledWith('fac-1', { set: { name: 'Pemba Hospital', region: null }, extrasSet: {}, extrasUnset: [] });
    expect(mocks.projectRegistryRows).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith({ kind: 'facility-map-rebuild', requestedBy: 'tester' });
  });

  it('reads a blank answer as a clear', async () => {
    const { d, facilityRegistry } = deps();
    await changeFacilityFields(d, 'fac-1', { formSchemaId: 'form-1', answers: { 'fld-fac-council': '  ' }, clear: [] });
    expect(facilityRegistry.patch.mock.calls[0][1]).toEqual({ set: { council: null }, extrasSet: {}, extrasUnset: [] });
  });

  it('refuses to clear the name, the code or a required field, and writes nothing', async () => {
    const { d, facilityRegistry } = deps();
    expect(await changeFacilityFields(d, 'fac-1', { formSchemaId: 'form-1', answers: {}, clear: ['fld-fac-name'] })).toEqual({ ok: false, status: 400, error: 'name is required' });
    expect(await changeFacilityFields(d, 'fac-1', { formSchemaId: 'form-1', answers: {}, clear: ['fld-fac-code'] })).toEqual({ ok: false, status: 400, error: 'a facility must have a facility code' });
    expect(await changeFacilityFields(d, 'fac-1', { formSchemaId: 'form-1', answers: {}, clear: ['fld-fac-district'] })).toEqual({ ok: false, status: 400, error: 'District is required' });
    expect(facilityRegistry.patch).not.toHaveBeenCalled();
  });

  it('refuses a field the form does not have, and an empty change', async () => {
    const { d } = deps();
    expect(await changeFacilityFields(d, 'fac-1', { formSchemaId: 'form-1', answers: { nope: 'x' }, clear: [] })).toEqual({ ok: false, status: 400, error: 'the facility form has no field "nope"' });
    expect(await changeFacilityFields(d, 'fac-1', { formSchemaId: 'form-1', answers: {}, clear: [] })).toEqual({ ok: false, status: 400, error: 'nothing to change' });
  });

  it('refuses an unknown register before writing', async () => {
    const { d, facilityRegistry } = deps();
    const out = await changeFacilityFields(d, 'fac-1', { formSchemaId: 'form-1', answers: { 'fld-fac-system': 'urn:nope' }, clear: [] });
    expect(out).toMatchObject({ ok: false, status: 400 });
    expect(facilityRegistry.patch).not.toHaveBeenCalled();
  });

  it('reports a facility that is not there', async () => {
    const { d, facilityRegistry } = deps();
    facilityRegistry.patch.mockResolvedValue(undefined);
    expect(await changeFacilityFields(d, 'nope', { formSchemaId: 'form-1', answers: { 'fld-fac-name': 'x' }, clear: [] })).toEqual({ ok: false, status: 404, error: 'not found' });
  });
});

describe('createFacility', () => {
  beforeEach(() => { mocks.projectRegistryRows.mockClear(); });
  const answers = {
    'fld-fac-system': 'urn:tz:hfr', 'fld-fac-code': 'X1', 'fld-fac-name': 'Pemba', 'fld-fac-country': 'TZ', 'fld-fac-zone': 'Z', 'fld-fac-district': 'D',
    'fld-fac-status': 'active', 'fld-fac-level': 'hosp',
  };

  it('adds through the insert, under the id the importer would give it', async () => {
    const { d, facilityRegistry } = deps();
    const out = await createFacility(d, { formSchemaId: 'form-1', answers });
    expect(out).toMatchObject({ ok: true, before: null, facility: { name: 'Pemba', source: 'manual' } });
    expect((facilityRegistry.insert.mock.calls[0][0] as { id: string }).id).toMatch(/^fac-/);
    expect(facilityRegistry.upsert).not.toHaveBeenCalled();
  });

  it('is a 409 when the insert finds the facility already there', async () => {
    const { d, facilityRegistry } = deps();
    facilityRegistry.insert.mockResolvedValue(null);
    expect(await createFacility(d, { formSchemaId: 'form-1', answers })).toEqual({ ok: false, status: 409, error: 'a facility with that national code already exists in this register' });
    expect(mocks.projectRegistryRows).not.toHaveBeenCalled();
  });

  it('refuses a missing required field', async () => {
    const { d, facilityRegistry } = deps();
    const { 'fld-fac-district': _d, ...partial } = answers;
    expect(await createFacility(d, { formSchemaId: 'form-1', answers: partial })).toEqual({ ok: false, status: 400, error: 'District is required' });
    expect(facilityRegistry.insert).not.toHaveBeenCalled();
  });
});
