import { describe, expect, it } from 'vitest';
import { buildIndex, searchDocs } from './search';
import {
  DOC_GROUPS,
  DOC_GUIDES,
  DOC_ORDER,
  DOC_VERSIONS,
  DEFAULT_DOC_VERSION,
  LOCALES,
  firstHeading,
  list,
  resolve,
} from './registry';

describe('docs registry', () => {
  it.each(LOCALES)('opens the current manual by default and preserves old links in %s', (locale) => {
    expect(DEFAULT_DOC_VERSION).toBe('0.1.8');
    expect(DOC_VERSIONS).toEqual(['0.1.8', '0.1.0']);
    expect(resolve(locale, 'query')?.localeUsed).toBe(locale);
    expect(resolve(locale, 'query', '0.1.0')).not.toBeNull();
    expect(resolve(locale, 'query', '0.1.8')).not.toBeNull();
  });
  it.each(LOCALES)('authors and indexes authentication providers in %s', (locale) => {
    const guide = resolve(locale, 'auth-providers');
    expect(guide?.localeUsed).toBe(locale);
    expect(guide?.content).toContain('IDENTITY_ADMIN_ADAPTER');
    expect(guide?.content).toContain('openldr user assign-role SUBJECT lab_admin');
    expect(searchDocs(buildIndex(list(locale)), guide!.title).map((hit) => hit.slug)).toContain('auth-providers');
  });
  it.each(LOCALES)('authors and indexes the sign-in guide in %s', (locale) => {
    const guide = resolve(locale, 'sign-in');
    expect(guide?.localeUsed).toBe(locale);
    expect(guide?.content).toContain('openldr user reset-password');
    expect(guide?.content).toContain('/docs/users');
    expect(searchDocs(buildIndex(list(locale)), guide!.title).map((hit) => hit.slug)).toContain('sign-in');
  });
  it.each(LOCALES)('authors and indexes the profile packs guide in %s', (locale) => {
    const guide = resolve(locale, 'profile-packs');
    expect(guide?.localeUsed).toBe(locale);
    expect(guide?.content).toContain('/docs/marketplace');
    expect(guide?.content).toContain('installing this pack needs the roles.manage capability');
    expect(searchDocs(buildIndex(list(locale)), guide!.title).map((hit) => hit.slug)).toContain('profile-packs');
  });
  it.each(LOCALES)('authors and indexes the lab setup guide in %s', (locale) => {
    const guide = resolve(locale, 'lab-setup');
    expect(guide?.localeUsed).toBe(locale);
    expect(guide?.requiredCapabilities).toEqual(['terminology.manage', 'settings.danger_zone']);
    expect(guide?.content).toContain('openldr lab requisitions rebuild --force');
    expect(guide?.content).toContain('/docs/forms');
    expect(guide?.content).not.toContain('/docs/reception');
    expect(guide?.content).not.toContain('openldr lab sections');
    expect(guide?.content).toContain('OPENLDR_KEY');
    expect(searchDocs(buildIndex(list(locale)), guide!.title).map((hit) => hit.slug)).toContain('lab-setup');
  });
  it('no longer ships the reception guide', () => {
    expect(DOC_GUIDES.some((guide) => guide.slug === 'reception')).toBe(false);
    for (const locale of LOCALES) expect(resolve(locale, 'reception')).toBeNull();
  });
  it.each(LOCALES)('authors and indexes the data exposure guide in %s', (locale) => {
    const guide = resolve(locale, 'data-exposure');
    expect(guide?.localeUsed).toBe(locale);
    expect(searchDocs(buildIndex(list(locale)), guide!.title).map((hit) => hit.slug)).toContain('data-exposure');
  });

  it('defines the approved guide groups in navigation order', () => {
    expect(DOC_GROUPS.map((group) => group.id)).toEqual([
      'start',
      'system-setup',
      'daily-work',
      'data-design',
      'administration',
      'personal',
      'more',
    ]);
  });

  it('defines the approved guides in navigation order', () => {
    expect(DOC_GUIDES.map((guide) => guide.slug)).toEqual([
      'start-here',
      'terminology',
      'facilities',
      'test-catalog',
      'lab-setup',
      'patients',
      'forms',
      'workflows',
      'map-to-fhir',
      'layouts',
      'dashboard',
      'reports',
      'report-pipeline',
      'query',
      'report-designer',
      'users',
      'roles',
      'audit',
      'activity',
      'settings',
      'first-run',
      'setup-checks',
      'laboratory',
      'data-exposure',
      'sync',
      'share-on-network',
      'network',
      'backups',
      'connectors',
      'connector-diagnose',
      'marketplace',
      'central-changes',
      'plugin-sites',
      'profile-packs',
      'auth-providers',
      'environment',
      'upgrading',
      'user-preferences',
      'sign-in',
      'advanced-docs',
    ]);
    expect(DOC_ORDER).toEqual(DOC_GUIDES.map((guide) => guide.slug));
  });

  it('defines the approved related-guide relationships', () => {
    expect(
      Object.fromEntries(DOC_GUIDES.map((guide) => [guide.slug, guide.relatedSlugs])),
    ).toEqual({
      'start-here': ['dashboard', 'reports', 'advanced-docs'],
      'user-preferences': ['start-here', 'dashboard', 'layouts'],
      'sign-in': ['user-preferences', 'users', 'setup-checks', 'first-run'],
      layouts: ['user-preferences', 'roles'],
      dashboard: ['reports', 'workflows', 'query', 'data-exposure', 'settings'],
      reports: ['dashboard', 'audit', 'report-designer', 'query'],
      workflows: ['report-pipeline', 'reports', 'connectors', 'audit', 'map-to-fhir'],
      'map-to-fhir': ['workflows', 'forms', 'terminology'],
      'report-pipeline': ['workflows', 'connectors', 'reports'],
      query: ['reports', 'report-designer', 'connectors'],
      'report-designer': ['reports', 'query', 'connectors'],
      forms: ['terminology', 'marketplace'],
      terminology: ['start-here', 'forms', 'test-catalog', 'facilities'],
      facilities: ['terminology', 'start-here', 'dashboard', 'user-preferences'],
      'test-catalog': ['terminology', 'facilities'],
      'lab-setup': ['test-catalog', 'forms', 'roles', 'users'],
      patients: ['facilities', 'test-catalog', 'data-exposure'],
      users: ['roles', 'audit', 'settings'],
      roles: ['users', 'audit', 'settings'],
      audit: ['users', 'workflows'],
      activity: ['workflows', 'audit'],
      settings: ['roles', 'connectors', 'marketplace', 'environment', 'sync'],
      'first-run': ['sign-in', 'setup-checks', 'laboratory'],
      'setup-checks': ['settings', 'connectors', 'connector-diagnose', 'first-run'],
      laboratory: ['settings', 'facilities', 'reports'],
      'data-exposure': ['settings', 'dashboard', 'query', 'connectors', 'reports'],
      sync: ['settings', 'users', 'environment'],
      'share-on-network': ['sign-in', 'first-run'],
      network: ['connectors', 'sync', 'workflows'],
      backups: ['settings', 'upgrading'],
      connectors: ['report-pipeline', 'settings', 'workflows', 'marketplace', 'query', 'connector-diagnose'],
      'connector-diagnose': ['connectors'],
      marketplace: ['settings', 'connectors', 'forms'],
      'central-changes': ['sync', 'marketplace', 'roles'],
      'plugin-sites': ['marketplace', 'dashboard'],
      'profile-packs': ['marketplace', 'roles', 'layouts', 'forms'],
      'auth-providers': ['environment', 'users', 'sync'],
      environment: ['settings', 'connectors'],
      upgrading: ['settings', 'environment', 'workflows'],
      'advanced-docs': ['start-here', 'settings'],
    });
  });

  it('gives every published guide complete metadata and valid relationships', () => {
    const slugs = new Set(DOC_GUIDES.map((guide) => guide.slug));

    for (const guide of DOC_GUIDES) {
      for (const relatedSlug of guide.relatedSlugs) {
        expect(slugs.has(relatedSlug), `${guide.slug} -> ${relatedSlug}`).toBe(true);
      }
      if (guide.status === 'published') {
        expect(guide.summary.trim(), `${guide.slug} summary`).not.toBe('');
        expect(guide.audience.length, `${guide.slug} audience`).toBeGreaterThan(0);
        expect(guide.estimatedMinutes, `${guide.slug} estimated time`).toBeGreaterThan(0);
        expect(guide.difficulty, `${guide.slug} difficulty`).toBeTruthy();
      }
    }
  });

  it('resolves an English page with metadata and a title from its H1', () => {
    const section = resolve('en', 'dashboard');
    expect(section).toMatchObject({
      slug: 'dashboard',
      group: 'daily-work',
      requiredRoles: [],
      difficulty: 'beginner',
      status: 'published',
      localeUsed: 'en',
    });
    expect(section!.title).toBe(firstHeading(section!.content));
  });

  it('falls back to English markdown after metadata lookup', () => {
    // Every current page has a French version, so use the 0.1.0 archive, where this one has none.
    const fr = resolve('fr', 'report-pipeline', '0.1.0');
    const en = resolve('en', 'report-pipeline', '0.1.0');
    expect(fr).toMatchObject({
      slug: 'report-pipeline',
      localeUsed: 'en',
    });
    expect(fr!.content).toBe(en!.content);
  });

  it('returns null for an unknown slug', () => {
    expect(resolve('en', 'nope')).toBeNull();
  });

  it('lists only authored guides in registry order', () => {
    const guideOrder = new Map(DOC_GUIDES.map((guide, index) => [guide.slug, index]));
    const slugs = list('en').map((section) => section.slug);
    expect(slugs).toContain('dashboard');
    expect(slugs).toContain('reports');
    expect(slugs).toContain('terminology');
    expect(slugs).toEqual(
      [...slugs].sort((left, right) => guideOrder.get(left)! - guideOrder.get(right)!),
    );
  });

  it('resolves every approved English guide once the web manual is authored', () => {
    expect(list('en').map((section) => section.slug)).toEqual(
      DOC_GUIDES.map((guide) => guide.slug),
    );
  });

  it('exposes the three locales', () => {
    expect(LOCALES).toEqual(['en', 'fr', 'pt']);
  });

  it('firstHeading reads the first H1 and falls back to empty', () => {
    expect(firstHeading('# Hello\n\nbody')).toBe('Hello');
    expect(firstHeading('no heading here')).toBe('');
  });

  it('excludes DHIS2 even while orphan markdown still exists', () => {
    expect(resolve('en', 'dhis2')).toBeNull();
    expect(list('en').some((section) => section.slug === 'dhis2')).toBe(false);
  });

  it('exposes the authored doc versions newest-first with a sane default', () => {
    expect(DOC_VERSIONS).toContain('0.1.0');
    // Newest-first ordering.
    expect(DOC_VERSIONS).toEqual([...DOC_VERSIONS].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)));
    // Default is an authored version.
    expect(DOC_VERSIONS).toContain(DEFAULT_DOC_VERSION);
  });

  it('resolves an explicit version and falls back to the latest for an unknown one', () => {
    const pinned = resolve('en', 'dashboard', '0.1.0');
    const fallback = resolve('en', 'dashboard', '99.0.0');
    const latest = resolve('en', 'dashboard', DEFAULT_DOC_VERSION);
    expect(pinned).not.toBeNull();
    // An unknown version falls back to the newest authored content, not null.
    expect(fallback).not.toBeNull();
    expect(fallback!.content).toBe(latest!.content);
    expect(list('en', '99.0.0').map((s) => s.slug)).toEqual(list('en', DEFAULT_DOC_VERSION).map((s) => s.slug));
  });
});
