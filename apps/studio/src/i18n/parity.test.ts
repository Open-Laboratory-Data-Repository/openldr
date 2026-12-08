import { describe, it, expect } from 'vitest';
import { en } from './en';
import { fr } from './fr';
import { pt } from './pt';
import { CAPABILITIES, CAPABILITY_KEYS, SYSTEM_ROLES } from '@openldr/rbac';

/** Recursively collect dotted key paths from a nested resource object. */
function keyPaths(obj: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === 'object' && !Array.isArray(v) ? keyPaths(v as Record<string, unknown>, path) : [path];
  });
}

const enKeys = keyPaths(en).sort();

describe('i18n key parity', () => {
  it('en has a non-trivial key set', () => {
    expect(enKeys.length).toBeGreaterThan(100);
  });
  it('fr matches en exactly', () => {
    expect(keyPaths(fr as Record<string, unknown>).sort()).toEqual(enKeys);
  });
  it('pt matches en exactly', () => {
    expect(keyPaths(pt as Record<string, unknown>).sort()).toEqual(enKeys);
  });
});

// A capability's label names a thing the way the thing's own screen names it.
describe('capability wording matches the screen', () => {
  const text = (res: unknown, path: string): string => {
    const v = path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), res);
    if (typeof v !== 'string') throw new Error(`no string at ${path}`);
    return v.toLowerCase();
  };

  it('French feature flags use the feature-flags screen term', () => {
    const term = text(fr, 'settings.general.flags.title');
    expect(text(fr, 'roles.capability.settings.feature_flags.label')).toContain(term);
    expect(text(fr, 'roles.capability.settings.feature_flags.description')).toContain(term);
  });

  it('Portuguese marketplace.manage uses the marketplace screen term for registries', () => {
    expect(text(pt, 'roles.capability.marketplace.manage.description')).toContain(text(pt, 'settings.marketplace.registriesTab'));
  });
});

// A capability key such as 'users.manage' is read as the path roles.capability.users.manage.
describe('capability labels', () => {
  const at = (res: Record<string, unknown>, path: string): unknown =>
    path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), res);

  it('every catalog key has a label and a description in en, fr and pt', () => {
    const missing: string[] = [];
    for (const [lang, res] of [['en', en], ['fr', fr], ['pt', pt]] as const) {
      for (const key of CAPABILITY_KEYS) {
        for (const part of ['label', 'description']) {
          const v = at(res as Record<string, unknown>, `roles.capability.${key}.${part}`);
          if (typeof v !== 'string' || v.trim() === '') missing.push(`${lang} ${key}.${part}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('holds no label for a key the catalog does not have', () => {
    const extra = keyPaths((en.roles as { capability: Record<string, unknown> }).capability)
      .map((p) => p.replace(/\.(label|description)$/, ''))
      .filter((k) => !CAPABILITY_KEYS.includes(k));
    expect([...new Set(extra)]).toEqual([]);
  });

  it('the English label and description are the catalog ones', () => {
    const res = en as Record<string, unknown>;
    const bad = CAPABILITIES.filter((c) =>
      at(res, `roles.capability.${c.key}.label`) !== c.label || at(res, `roles.capability.${c.key}.description`) !== c.description,
    ).map((c) => c.key);
    expect(bad).toEqual([]);
  });
});

// A system role slug such as 'lab_manager' is read as users.roleNames.lab_manager.
describe('system role names', () => {
  it('every system role has a name in en, fr and pt', () => {
    const missing: string[] = [];
    for (const [lang, res] of [['en', en], ['fr', fr], ['pt', pt]] as const) {
      const names = (res.users as { roleNames: Record<string, unknown> }).roleNames;
      for (const r of SYSTEM_ROLES) {
        const v = names[r.slug];
        if (typeof v !== 'string' || v.trim() === '') missing.push(`${lang} ${r.slug}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('the English names are the seeded names, so an English page reads the same', () => {
    const names = (en.users as { roleNames: Record<string, string> }).roleNames;
    expect(SYSTEM_ROLES.filter((r) => names[r.slug] !== r.name).map((r) => r.slug)).toEqual([]);
  });

  it('every system role has a description in en, fr and pt, and the English one is the seeded text', () => {
    const missing: string[] = [];
    for (const [lang, res] of [['en', en], ['fr', fr], ['pt', pt]] as const) {
      const d = (res.users as { roleDescriptions: Record<string, unknown> }).roleDescriptions;
      for (const r of SYSTEM_ROLES) if (typeof d[r.slug] !== 'string' || (d[r.slug] as string).trim() === '') missing.push(`${lang} ${r.slug}`);
    }
    expect(missing).toEqual([]);
    const enD = (en.users as { roleDescriptions: Record<string, string> }).roleDescriptions;
    expect(SYSTEM_ROLES.filter((r) => enD[r.slug] !== r.description).map((r) => r.slug)).toEqual([]);
  });
});

// Forms row action: French and Portuguese readers saw the English View/Run.
describe('forms row action', () => {
  it('View/Run is translated in fr and pt', () => {
    expect([fr.forms.viewRun, pt.forms.viewRun].filter((v) => v === en.forms.viewRun)).toEqual([]);
  });
});
