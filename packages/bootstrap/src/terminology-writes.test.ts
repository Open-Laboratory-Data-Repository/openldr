import { describe, expect, it, vi } from 'vitest';
import {
  importValueSetFile, resolveCodingSystem, shapeTermRows, termCreateAudit, termImportAudit, termUpdateAudit, ValueSetExistsError,
} from './terminology-writes';

const SYSTEMS = [{ id: 'cs-1', url: 'http://x', systemCode: 'X' }, { id: 'cs-2', url: null, systemCode: 'Y' }];

function fakeAdmin() {
  return {
    codingSystems: { list: vi.fn(async () => SYSTEMS) },
    valueSets: {
      getByUrl: vi.fn(async (): Promise<unknown> => null),
      importFhir: vi.fn(async () => ({ id: 'vs-1', url: 'http://vs' })),
      importFhirCatalog: vi.fn(async () => ({ imported: 2, skipped: 1 })),
    },
  };
}
type Admin = Parameters<typeof importValueSetFile>[0];

describe('resolveCodingSystem', () => {
  it('finds a system by id or by canonical url', async () => {
    const admin = fakeAdmin();
    expect(await resolveCodingSystem(admin as never, 'cs-1')).toEqual({ url: 'http://x', systemCode: 'X' });
    expect(await resolveCodingSystem(admin as never, 'http://x')).toEqual({ url: 'http://x', systemCode: 'X' });
  });

  it('refuses an unknown system or one with no url, as not-found', async () => {
    const admin = fakeAdmin();
    await expect(resolveCodingSystem(admin as never, 'nope')).rejects.toMatchObject({ kind: 'not-found' });
    await expect(resolveCodingSystem(admin as never, 'cs-2')).rejects.toMatchObject({ kind: 'not-found' });
  });
});

describe('term audits and rows', () => {
  it('builds the entries the route has always recorded', () => {
    const term = { code: 'A' } as never;
    expect(termCreateAudit('http://x', term)).toEqual({ action: 'term.create', entityType: 'term', entityId: 'A', before: null, after: term, metadata: { system: 'http://x' } });
    expect(termUpdateAudit('http://x', 'A', term)).toEqual({ action: 'term.update', entityType: 'term', entityId: 'A', before: null, after: term, metadata: { system: 'http://x' } });
    expect(termImportAudit('http://x', 'cs-1', { imported: 3 })).toEqual({
      action: 'term.import', entityType: 'term', entityId: 'http://x', before: null, after: null, metadata: { systemId: 'cs-1', result: { imported: 3 } },
    });
  });

  it('gives a row with no status ACTIVE and keeps a given one', () => {
    expect(shapeTermRows([{ system: 's', code: 'a', display: null, status: undefined, properties: null }, { system: 's', code: 'b', display: null, status: 'DRAFT', properties: null }] as never))
      .toEqual([{ system: 's', code: 'a', display: null, status: 'ACTIVE', properties: null }, { system: 's', code: 'b', display: null, status: 'DRAFT', properties: null }]);
  });
});

describe('importValueSetFile', () => {
  it('imports a catalog through the catalog import, which skips value sets already here', async () => {
    const admin = fakeAdmin();
    const catalog = { valueSets: [{ resourceType: 'ValueSet', url: 'http://vs' }] };
    expect(await importValueSetFile(admin as unknown as Admin, catalog, {})).toEqual({ kind: 'catalog', result: { imported: 2, skipped: 1 } });
    expect(admin.valueSets.importFhirCatalog).toHaveBeenCalledWith(catalog);
    expect(admin.valueSets.importFhir).not.toHaveBeenCalled();
  });

  it('imports one value set under the publisher given, and says it is new', async () => {
    const admin = fakeAdmin();
    const out = await importValueSetFile(admin as unknown as Admin, { resourceType: 'ValueSet', url: 'http://vs' }, { publisherId: 'pub-1' });
    expect(out).toEqual({ kind: 'single', saved: { id: 'vs-1', url: 'http://vs' }, replaced: false });
    expect(admin.valueSets.importFhir).toHaveBeenCalledWith({ resourceType: 'ValueSet', url: 'http://vs' }, { publisherId: 'pub-1' });
  });

  it('refuses to replace a value set with the same url unless asked, and writes nothing', async () => {
    const admin = fakeAdmin();
    admin.valueSets.getByUrl.mockResolvedValue({ id: 'vs-0', url: 'http://vs' });
    await expect(importValueSetFile(admin as unknown as Admin, { resourceType: 'ValueSet', url: 'http://vs' }, {})).rejects.toBeInstanceOf(ValueSetExistsError);
    expect(admin.valueSets.importFhir).not.toHaveBeenCalled();
    const out = await importValueSetFile(admin as unknown as Admin, { resourceType: 'ValueSet', url: 'http://vs' }, { replace: true });
    expect(out).toMatchObject({ kind: 'single', replaced: true });
  });
});
