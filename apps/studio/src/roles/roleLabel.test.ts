import { describe, expect, it } from 'vitest';
import { roleDescription, roleLabel } from './roleLabel';

const t = (key: string, opts?: { defaultValue?: string }) =>
  ({
    'users.roleNames.lab_technician': 'Technicien de laboratoire',
    'users.roleDescriptions.system_auditor': 'Supervision en lecture seule, plus le journal d’audit.',
  } as Record<string, string>)[key] ?? opts?.defaultValue ?? key;

describe('roleLabel', () => {
  it('translates a system role that still has its seeded name', () => {
    expect(roleLabel({ slug: 'lab_technician', name: 'Lab Technician', isSystem: true }, t)).toBe('Technicien de laboratoire');
  });
  it('keeps a name an administrator changed, and every custom role name', () => {
    expect(roleLabel({ slug: 'lab_technician', name: 'Bench staff', isSystem: true }, t)).toBe('Bench staff');
    expect(roleLabel({ slug: 'lab_technician', name: 'Lab Technician', isSystem: false }, t)).toBe('Lab Technician');
    expect(roleLabel({ slug: 'night_shift', name: 'Night shift', isSystem: false }, t)).toBe('Night shift');
  });
});

describe('roleDescription', () => {
  const seeded = 'Read-only oversight plus the audit log.';
  it('translates a system role that still has its seeded description', () => {
    expect(roleDescription({ slug: 'system_auditor', description: seeded, isSystem: true }, t)).toBe('Supervision en lecture seule, plus le journal d’audit.');
  });
  it('keeps a description an administrator changed, an empty one, and every custom role description', () => {
    expect(roleDescription({ slug: 'system_auditor', description: 'Our auditors', isSystem: true }, t)).toBe('Our auditors');
    expect(roleDescription({ slug: 'system_auditor', description: null, isSystem: true }, t)).toBe('');
    expect(roleDescription({ slug: 'system_auditor', description: seeded, isSystem: false }, t)).toBe(seeded);
  });
});
