import { describe, expect, it } from 'vitest';
import { formCreateFromImport } from './form-import';

describe('formCreateFromImport', () => {
  it('returns null for a file with no name', () => {
    expect(formCreateFromImport({ fields: [], sections: [] })).toBeNull();
  });

  it("wraps the file as schema and defaults targetPages to ['forms']", () => {
    const file = { name: 'Intake', fields: [], sections: [] };
    expect(formCreateFromImport(file)).toEqual({
      name: 'Intake',
      versionLabel: null,
      fhirResourceType: null,
      targetPages: ['forms'],
      schema: file,
    });
  });

  // Export writes each list's codes in a contained ValueSet that the item points at with "#id".
  // Import keeps the list's own url, so the field still reads the live list, not a fixed copy.
  it('reads a list field exported with its codes as the list url', () => {
    const q = {
      resourceType: 'Questionnaire', title: 'Facility', status: 'active',
      contained: [{
        resourceType: 'ValueSet', id: 'vs-1', url: 'urn:openldr:valueset:country', status: 'active',
        expansion: { timestamp: '2026-12-18T00:00:00Z', total: 1, contains: [{ system: 'urn:iso:std:iso:3166', code: 'TZA', display: 'Tanzania' }] },
      }],
      item: [{ linkId: 'fld-fac-country', text: 'Country', type: 'string', answerValueSet: '#vs-1' }],
    };
    const field = (formCreateFromImport(q)!.schema as { fields: Array<{ valueSetUrl?: string; valueSetOptions?: unknown }> }).fields[0]!;
    expect(field.valueSetUrl).toBe('urn:openldr:valueset:country');
    expect(field.valueSetOptions).toBeUndefined();
  });
});
