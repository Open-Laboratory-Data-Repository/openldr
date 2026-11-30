import { describe, expect, it } from 'vitest';
import { capabilityLabel } from './capability-label';

// Central management slice 2 live check: manifest capabilities are objects. A site admin is shown
// one line per capability, and approval compares those lines, so a label must be readable and stable.
describe('capabilityLabel', () => {
  it('a capability with no settings is its kind', () => {
    expect(capabilityLabel({ kind: 'host:db' })).toBe('host:db');
  });
  it('lists settings by name, values in order, so the label is stable', () => {
    expect(capabilityLabel({ kind: 'emit-fhir', resourceTypes: ['Specimen', 'Patient'] })).toBe('emit-fhir (resourceTypes: Patient, Specimen)');
    expect(capabilityLabel({ resourceTypes: ['Patient'], fields: ['name'], kind: 'data-scope' })).toBe('data-scope (fields: name; resourceTypes: Patient)');
  });
  it('an empty list shows as none, so it differs from a missing setting only in words', () => {
    expect(capabilityLabel({ kind: 'net-egress', allowedHosts: [] })).toBe('net-egress (allowedHosts: none)');
  });
  it('a plain string stays as it is', () => {
    expect(capabilityLabel('fhir:read')).toBe('fhir:read');
  });
  it('anything else is its JSON, so it is never shown as [object Object]', () => {
    expect(capabilityLabel({ nokind: 1 })).toBe('{"nokind":1}');
  });
});
