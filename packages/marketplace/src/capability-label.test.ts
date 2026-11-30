import { describe, expect, it } from 'vitest';
import { capabilityLabel } from './capability-label';

// Central management slice 2: manifest capabilities are objects. A site admin is shown one line per
// capability, and approval compares those lines, so a line must be stable and never shared by two
// different permissions (Codex #651).
describe('capabilityLabel', () => {
  it('a capability with no settings is its kind', () => {
    expect(capabilityLabel({ kind: 'host:db' })).toBe('host:db');
  });
  it('lists settings by name, list values sorted and quoted, so the label is stable', () => {
    expect(capabilityLabel({ kind: 'emit-fhir', resourceTypes: ['Specimen', 'Patient'] })).toBe('emit-fhir (resourceTypes: ["Patient","Specimen"])');
    expect(capabilityLabel({ resourceTypes: ['Patient'], fields: ['name'], kind: 'data-scope' })).toBe('data-scope (fields: ["name"]; resourceTypes: ["Patient"])');
  });
  it('an empty list is [], never a word a real value could also be', () => {
    expect(capabilityLabel({ kind: 'net-egress', allowedHosts: [] })).toBe('net-egress (allowedHosts: [])');
  });
  it('distinct permissions never share a label', () => {
    const pairs: [unknown, unknown][] = [
      [{ kind: 'net-egress', allowedHosts: ['a, b'] }, { kind: 'net-egress', allowedHosts: ['a', 'b'] }],
      [{ kind: 'net-egress', allowedHosts: [] }, { kind: 'net-egress', allowedHosts: ['none'] }],
      [{ kind: 'net-egress', allowedHosts: ['a"]; x: ["b'] }, { kind: 'net-egress', allowedHosts: ['a'], x: ['b'] }],
      [{ kind: 'read-input', formats: ['1'] }, { kind: 'read-input', formats: [1] }],
    ];
    for (const [a, b] of pairs) expect(capabilityLabel(a)).not.toBe(capabilityLabel(b));
  });
  it('a plain string stays as it is', () => {
    expect(capabilityLabel('fhir:read')).toBe('fhir:read');
  });
  it('anything else is its JSON, so it is never shown as [object Object]', () => {
    expect(capabilityLabel({ nokind: 1 })).toBe('{"nokind":1}');
  });
});
