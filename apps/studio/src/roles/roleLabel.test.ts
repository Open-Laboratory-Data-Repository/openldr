import { describe, expect, it } from 'vitest';
import { roleLabel } from './roleLabel';

const t = (key: string, opts?: { defaultValue?: string }) =>
  ({ 'users.roleNames.lab_technician': 'Technicien de laboratoire' } as Record<string, string>)[key] ?? opts?.defaultValue ?? key;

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
