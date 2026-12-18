import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleForms } from '@openldr/forms';

const mocks = vi.hoisted(() => ({ createAppContext: vi.fn(), recordAuditEvent: vi.fn() }));

vi.mock('@openldr/config', () => ({ loadConfig: vi.fn(() => ({ config: true })) }));
vi.mock('./cli-actor', () => ({ cliActor: () => ({ actorType: 'cli', actorId: null, actorName: 'tester' }) }));
vi.mock('../../bootstrap/src/facility-reconcile', () => ({ projectRegistryRows: async () => true }));
vi.mock('../../bootstrap/src/facility-controlled-fields', () => ({
  CONTROLLED_FIELDS: ['level', 'status', 'country'],
  resolveControlledFields: async () => ({
    mapped: { level: new Map(), status: new Map(), country: new Map() },
    unmapped: { level: [], status: [], country: [] },
  }),
}));
// The shared facility write code runs for real. Only the context, the audit write and the register
// lookup are faked.
vi.mock('@openldr/bootstrap', async () => ({
  ...await import('../../bootstrap/src/facility-writes'),
  createAppContext: mocks.createAppContext,
  recordAuditEvent: mocks.recordAuditEvent,
}));
vi.mock('@openldr/db', async (orig) => ({
  ...await orig<typeof import('@openldr/db')>(),
  createFacilityRegisterSourceStore: () => ({ getByUrl: async (url: string) => (url === 'urn:tz:hfr' ? { url, active: true } : undefined) }),
}));

import { answersFrom, runFacilityAdd, runFacilitySet, typedValue } from './facilities-write';

const FORM = sampleForms.find((f) => (f as { targetPages?: string[] }).targetPages?.includes('facilities'))!;
const FIELDS = FORM.fields as { id: string; apiProperty?: string | null; fieldType?: string }[];
const STORED = {
  id: 'fac-1', facilitySystem: 'urn:tz:hfr', facilityCode: 'X1', name: 'Pemba', district: 'D', source: 'import' as const, extras: {},
};
// The three picker fields on the sample form, each with one code in its list.
const LISTS: Record<string, { system: string; code: string; display: string }[]> = {
  'urn:openldr:valueset:country': [{ system: 'urn:iso:std:iso:3166', code: 'TZ', display: 'Tanzania' }],
  'urn:openldr:valueset:location-status': [{ system: 'http://hl7.org/fhir/location-status', code: 'active', display: 'Active' }],
  'urn:openldr:valueset:facility-type': [{ system: 'urn:openldr:cs:facility-type', code: 'hosp', display: 'Hospital' }],
};
const admin = {
  valueSets: {
    getByUrl: async (url: string) => (LISTS[url] ? { id: url, url } : null),
    expand: async (id: string) => ({ codes: LISTS[id] ?? [], total: (LISTS[id] ?? []).length }),
  },
};
const ADD = [
  'facilitySystem=urn:tz:hfr', 'facilityCode=X1', 'name=Pemba', 'country=TZ', 'zone=Z', 'district=D', 'status=active', 'level=hosp',
];

describe('facilities add and set', () => {
  let out: string;
  let err: string;
  let registry: { insert: ReturnType<typeof vi.fn>; patch: ReturnType<typeof vi.fn> };
  let published: { id: string; name: string }[];
  let form: unknown;
  const close = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    out = '';
    err = '';
    published = [{ id: 'form-1', name: 'Facility' }];
    form = FORM;
    registry = {
      insert: vi.fn(async (rec: Record<string, unknown>): Promise<unknown> => rec),
      patch: vi.fn(async (_id: string, change: { set?: Record<string, unknown> }): Promise<unknown> => ({ before: STORED, after: { ...STORED, ...change.set } })),
    };
    mocks.createAppContext.mockImplementation(async () => ({
      facilityRegistry: registry,
      forms: {
        listPublished: vi.fn(async () => published),
        get: vi.fn(async () => ({ schema: form, targetPages: ['facilities'] })),
      },
      facilityJobs: { enqueue: vi.fn(async () => ({ job: null, coalesced: false })) },
      internalDb: {},
      logger: { error: vi.fn() },
      terminology: { admin },
      close,
    }));
    vi.spyOn(process.stdout, 'write').mockImplementation((s) => { out += String(s); return true; });
    vi.spyOn(process.stderr, 'write').mockImplementation((s) => { err += String(s); return true; });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('adds a facility by apiProperty keys, audits facility.create, and closes the context', async () => {
    expect(await runFacilityAdd({ set: ADD, json: false })).toBe(0);
    const rec = registry.insert.mock.calls[0][0] as Record<string, unknown>;
    // A picked code is stored as the column's code, as the sheet's picker stores it.
    expect(rec).toMatchObject({ name: 'Pemba', facilityCode: 'X1', district: 'D', country: 'TZ', status: 'active', level: 'hosp', source: 'manual' });
    expect(out).toBe(`added facility ${rec.id as string} (Pemba)\n`);
    expect(mocks.recordAuditEvent.mock.calls[0][2]).toMatchObject({ action: 'facility.create', entityType: 'facility', before: null });
    expect(close).toHaveBeenCalled();
  });

  it('refuses an add that finds the facility already here', async () => {
    registry.insert.mockResolvedValue(null);
    expect(await runFacilityAdd({ set: ADD, json: false })).toBe(1);
    expect(err).toBe('facilities add refused: a facility with that national code already exists in this register\n');
    expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
  });

  it('refuses when no form, or more than one, targets the Facilities page', async () => {
    published = [];
    expect(await runFacilityAdd({ set: ADD, json: false })).toBe(1);
    published = [{ id: 'a', name: 'B form' }, { id: 'b', name: 'A form' }];
    expect(await runFacilityAdd({ set: ADD, json: false })).toBe(1);
    expect(err).toBe(
      'facilities add refused: no published form targets the Facilities page\n'
      + 'facilities add refused: more than one published form targets the Facilities page (A form, B form); unpublish all but one\n',
    );
    expect(registry.insert).not.toHaveBeenCalled();
  });

  it('changes only the named fields, by field id or apiProperty, and audits facility.update', async () => {
    expect(await runFacilitySet('fac-1', { set: ['fld-fac-name=Pemba Hospital'], clear: ['council'], force: true, json: false })).toBe(0);
    expect(registry.patch).toHaveBeenCalledWith('fac-1', { set: { name: 'Pemba Hospital', council: null }, extrasSet: {}, extrasUnset: [] });
    expect(out).toBe('changed facility fac-1 (Pemba Hospital)\n');
    expect(mocks.recordAuditEvent.mock.calls[0][2]).toMatchObject({ action: 'facility.update', entityId: 'fac-1', before: STORED });
  });

  it('refuses set without --force, or with nothing to change, before opening the database', async () => {
    expect(await runFacilitySet('fac-1', { set: ['name=x'], json: false })).toBe(1);
    expect(await runFacilitySet('fac-1', { set: [], clear: [], force: true, json: false })).toBe(1);
    expect(err).toBe(
      'facilities set refused: it changes a stored facility. Run it again with --force.\n'
      + 'facilities set refused: give at least one --set <field>=<value> or --clear <field>\n',
    );
    expect(mocks.createAppContext).not.toHaveBeenCalled();
  });

  it('refuses a picked code that is not in the field\'s list', async () => {
    expect(await runFacilityAdd({ set: ADD.map((a) => (a === 'country=TZ' ? 'country=XX' : a)), json: false })).toBe(1);
    expect(err).toBe("facilities add refused: 'XX' is not in the Country list. List its codes with: openldr terminology expand urn:openldr:valueset:country\n");
    expect(registry.insert).not.toHaveBeenCalled();
  });

  it('needs <system>|<code> when the list holds the code under two systems, and refuses a record field', async () => {
    LISTS['urn:openldr:valueset:country'].push({ system: 'urn:other', code: 'TZ', display: 'Other TZ' });
    try {
      expect(await runFacilitySet('fac-1', { set: ['country=TZ'], force: true, json: false })).toBe(1);
      expect(await runFacilitySet('fac-1', { set: ['country=urn:other|TZ'], force: true, json: false })).toBe(0);
    } finally {
      LISTS['urn:openldr:valueset:country'].pop();
    }
    expect(err).toBe("facilities set refused: 'TZ' is in the Country list under more than one system (urn:iso:std:iso:3166, urn:other); give <system>|<code>\n");
    expect(registry.patch).toHaveBeenCalledWith('fac-1', { set: { country: 'TZ' }, extrasSet: {}, extrasUnset: [] });

    form = { ...FORM, fields: [...FORM.fields, { ...FORM.fields[2], id: 'fld-lab', displayLabel: 'Parent lab', apiProperty: 'parentLab', fieldType: 'reference', referenceTarget: 'Organization', required: false, order: 30 }] };
    expect(await runFacilitySet('fac-1', { set: ['parentLab=Organization/1'], force: true, json: false })).toBe(1);
    expect(err).toContain('facilities set refused: Parent lab points at a record, which the CLI cannot look up. Set it on the Facilities page in Studio\n');
  });

  it('refuses a value the form does not allow on a custom field, and only checks the fields it touches', async () => {
    form = {
      ...FORM,
      fields: [
        ...FORM.fields,
        { ...FORM.fields[2], id: 'fld-beds', displayLabel: 'Beds', apiProperty: 'beds', fieldType: 'number', required: false, constraints: { min: 0, max: 500 }, order: 20 },
        { ...FORM.fields[2], id: 'fld-kind', displayLabel: 'Kind', apiProperty: 'kind', fieldType: 'select', required: false, valueSetOptions: [{ code: 'a', display: 'A' }], order: 21 },
      ],
    };
    expect(await runFacilitySet('fac-1', { set: ['beds=900'], force: true, json: false })).toBe(1);
    expect(await runFacilitySet('fac-1', { set: ['kind=z'], force: true, json: false })).toBe(1);
    expect(err).toBe("facilities set refused: Beds must be <= 500\nfacilities set refused: Kind 'z' is not an allowed option\n");
    expect(registry.patch).not.toHaveBeenCalled();
    // A value the command does not touch is not checked, so an old value elsewhere cannot block it.
    expect(await runFacilitySet('fac-1', { set: ['beds=40'], force: true, json: false })).toBe(0);
    expect(registry.patch).toHaveBeenCalledWith('fac-1', { set: {}, extrasSet: { beds: 40 }, extrasUnset: [] });
  });

  it('refuses a published form the sheet could not read', async () => {
    form = { fields: 'not a list' };
    expect(await runFacilityAdd({ set: ADD, json: false })).toBe(1);
    expect(err).toMatch(/^facilities add refused: the published facility form is not valid: /);
  });

  it('refuses an unknown field and a field both set and cleared', async () => {
    expect(await runFacilitySet('fac-1', { set: ['nope=1'], force: true, json: false })).toBe(1);
    expect(await runFacilitySet('fac-1', { set: ['name=x'], clear: ['fld-fac-name'], force: true, json: false })).toBe(1);
    expect(err).toBe('facilities set refused: the facility form has no field "nope"\nfacilities set refused: name and fld-fac-name both change name; give only one\n');
    expect(registry.patch).not.toHaveBeenCalled();
  });
});

describe('typed values', () => {
  it('keeps a number as a number, a yes/no as a boolean, and a multi-pick as a list', () => {
    expect(typedValue({ id: 'n', fieldType: 'number' }, ' -5.25 ')).toEqual({ ok: true, value: -5.25 });
    expect(typedValue({ id: 'n', apiProperty: 'latitude', fieldType: 'number' }, 'far')).toEqual({ ok: false, error: 'latitude needs a number, not "far"' });
    expect(typedValue({ id: 'b', fieldType: 'boolean' }, 'Yes')).toEqual({ ok: true, value: true });
    expect(typedValue({ id: 'b', fieldType: 'boolean' }, 'maybe')).toEqual({ ok: false, error: 'b needs true or false, not "maybe"' });
    expect(typedValue({ id: 'm', fieldType: 'multiselect' }, 'a, b,,c')).toEqual({ ok: true, value: ['a', 'b', 'c'] });
    expect(typedValue({ id: 't', fieldType: 'text' }, '007')).toEqual({ ok: true, value: '007' });
  });

  it('refuses a coordinate that is not a number, whatever the field type says', () => {
    expect(typedValue({ id: 'lat', apiProperty: 'latitude', fieldType: 'text' }, '-6.1')).toEqual({ ok: true, value: -6.1 });
    expect(typedValue({ id: 'lon', apiProperty: 'longitude', fieldType: 'text' }, 'east')).toEqual({ ok: false, error: 'longitude needs a number, not "east"' });
  });

  it('refuses a field mapped to a retired column, by its key or its id', () => {
    const fields = [{ id: 'fld-old', apiProperty: 'nationalCode' }];
    const error = 'the facility form\'s field "fld-old" maps to nationalCode, which is no longer stored. Map it to facilityCode in the form builder';
    expect(answersFrom(fields, ['nationalCode=X'], [])).toEqual({ ok: false, error });
    expect(answersFrom(fields, [], ['fld-old'])).toEqual({ ok: false, error });
  });

  it('refuses a key that names two different fields', () => {
    const fields = [{ id: 'name', apiProperty: 'phone' }, { id: 'x', apiProperty: 'name' }];
    expect(answersFrom(fields, ['name=1'], [])).toEqual({ ok: false, error: '"name" names more than one field on the facility form (name, x); use the field id' });
  });

  it('refuses two field ids that store the same value, set twice or set and cleared', () => {
    const fields = [{ id: 'fld-a', apiProperty: 'district' }, { id: 'fld-b', apiProperty: 'district' }];
    expect(answersFrom(fields, ['fld-a=X', 'fld-b=Y'], [])).toEqual({ ok: false, error: 'fld-a and fld-b both change district; give only one' });
    expect(answersFrom(fields, ['fld-a=X'], ['fld-b'])).toEqual({ ok: false, error: 'fld-a and fld-b both change district; give only one' });
    const extras = [{ id: 'fld-c', apiProperty: 'owner' }, { id: 'fld-d', apiProperty: 'owner' }];
    expect(answersFrom(extras, ['fld-c=X', 'fld-d=Y'], [])).toEqual({ ok: false, error: 'fld-c and fld-d both change extras.owner; give only one' });
  });

  it('refuses a --set with no = and a field given twice', () => {
    expect(answersFrom(FIELDS, ['name'], [])).toEqual({ ok: false, error: '--set needs <field>=<value>, not "name"' });
    expect(answersFrom(FIELDS, ['name=a', 'name=b'], [])).toEqual({ ok: false, error: 'name is given twice' });
    expect(answersFrom(FIELDS, ['name=a', 'fld-fac-name=b'], [])).toEqual({ ok: false, error: 'name and fld-fac-name both change name; give only one' });
  });
});
