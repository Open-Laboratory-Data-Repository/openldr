import { describe, it, expect, vi } from 'vitest';
import { Kysely } from 'kysely';
import { newDb } from 'pg-mem';
import { internalMigrations } from './migrations/internal/index';
import { createTerminologyAdminStore, defaultSystemUrl, TerminologyAdminError, type TermMappingInput } from './terminology-admin-store';
import { referenceCapture } from './reference-capture';
import { FACILITY_REGISTER_KIND } from './migrations/internal/081_facility_source_and_register_state';
import type { InternalSchema } from './schema/internal';

// Same pg-mem migrated-db construction as 012_terminology_admin.test.ts.
// The migration seeds 6 publishers and backfills any existing terminology_concepts rows;
// the test db starts empty of concepts so no coding_systems rows exist at boot.
async function makeMigratedDb(): Promise<Kysely<InternalSchema>> {
  const mem = newDb();
  const db = mem.adapters.createKysely() as Kysely<InternalSchema>;
  for (const migration of Object.values(internalMigrations)) {
    await (migration as { up: (db: Kysely<unknown>) => Promise<void> }).up(db as Kysely<unknown>);
  }
  // Migrations 143 and 144 seed SNOMED links for the specimen types. These tests count every mapping row.
  await db.deleteFrom('term_mappings').where('id', 'like', 'tm-m143-%').execute();
  await db.deleteFrom('term_mappings').where('id', 'like', 'tm-m144-%').execute();
  await db.deleteFrom('concept_map_elements').where('map_url', '=', 'urn:openldr:terminology:local-map').where('target_system', '=', 'http://snomed.info/sct').execute();
  return db;
}

describe('terminology admin store', () => {
  async function store() {
    const db = await makeMigratedDb();
    return { db, s: createTerminologyAdminStore(db) };
  }

  it('lists the seeded publishers ordered by sort_order', async () => {
    const { s } = await store();
    const pubs = await s.publishers.list();
    expect(pubs[0].name).toBe('System');
    expect(pubs.find((p) => p.name === 'LOINC')?.role).toBe('external');
  });

  it('creates, updates, and deletes a custom publisher', async () => {
    const { s } = await store();
    const p = await s.publishers.create({ name: 'My Lab', role: 'local', icon: '🧪' });
    expect(p.seeded).toBe(false);
    const u = await s.publishers.update(p.id, { name: 'My Lab 2', role: 'external', icon: null });
    expect(u.name).toBe('My Lab 2');
    await s.publishers.delete(p.id);
    expect((await s.publishers.list()).find((x) => x.id === p.id)).toBeUndefined();
  });

  it('refuses to delete a seeded publisher', async () => {
    const { s } = await store();
    const loinc = (await s.publishers.list()).find((p) => p.name === 'LOINC')!;
    await expect(s.publishers.delete(loinc.id)).rejects.toMatchObject({ kind: 'conflict' });
  });

  it('rejects a duplicate code-system url with a conflict', async () => {
    const { s } = await store();
    await s.codingSystems.create({ systemCode: 'A', systemName: 'A', url: 'http://dup.org', active: true, publisherId: null });
    await expect(
      s.codingSystems.create({ systemCode: 'B', systemName: 'B', url: 'http://dup.org', active: true, publisherId: null }),
    ).rejects.toMatchObject({ kind: 'conflict' });
  });

  it('gives a code system with a blank URL a default one, so its terms can be stored', async () => {
    const { s } = await store();
    const blank = await s.codingSystems.create({ systemCode: 'My Local', systemName: 'My local list', url: '  ', active: true, publisherId: null });
    expect(blank.url).toBe('urn:openldr:cs:my-local');
    const none = await s.codingSystems.create({ systemCode: 'NOURL', systemName: 'No url', active: true, publisherId: null });
    expect(none.url).toBe('urn:openldr:cs:nourl');
    // Editing with the URL blank again keeps the URL the terms are filed under.
    const kept = await s.codingSystems.update(none.id, { systemCode: 'NOURL', systemName: 'renamed', url: '', active: true, publisherId: null });
    expect(kept.url).toBe('urn:openldr:cs:nourl');
    expect(defaultSystemUrl('  A/B c ')).toBe('urn:openldr:cs:a-b-c');
  });

  it('updates a code system but keeps system_code immutable, and 404s on missing', async () => {
    const { s } = await store();
    const sys = await s.codingSystems.create({ systemCode: 'ORIG', systemName: 'orig', active: true, publisherId: null });
    const u = await s.codingSystems.update(sys.id, { systemCode: 'IGNORED', systemName: 'renamed', url: 'http://u.org', active: false, publisherId: null });
    expect(u.systemCode).toBe('ORIG'); // immutable
    expect(u.systemName).toBe('renamed');
    await expect(s.codingSystems.update('no-such', { systemCode: 'X', systemName: 'X', active: true, publisherId: null })).rejects.toMatchObject({ kind: 'not-found' });
  });

  it('creates a code system and reports deletion impact', async () => {
    const { db, s } = await store();
    const sys = await s.codingSystems.create({ systemCode: 'X', systemName: 'X system', url: 'http://x.org', active: true, publisherId: null });
    await db.insertInto('terminology_concepts').values([
      { system: 'http://x.org', code: 'a', display: 'A', status: null, properties: null },
      { system: 'http://x.org', code: 'b', display: 'B', status: null, properties: null },
    ]).execute();
    const impact = await s.codingSystems.deletionImpact(sys.id);
    expect(impact.termCount).toBe(2);
  });

  it('upserts a coding system by url (idempotent, updates name)', async () => {
    const { s } = await store();
    await s.codingSystems.upsertByUrl({ url: 'http://loinc.org', systemCode: 'LOINC', systemName: 'LOINC v1', publisherId: 'pub-loinc' });
    await s.codingSystems.upsertByUrl({ url: 'http://loinc.org', systemCode: 'LOINC', systemName: 'LOINC v2', publisherId: 'pub-loinc' });
    const rows = (await s.codingSystems.list()).filter((c) => c.url === 'http://loinc.org');
    expect(rows).toHaveLength(1);
    expect(rows[0].systemName).toBe('LOINC v2');
  });

  it('activate switches on an inactive system and leaves the rest of the row alone', async () => {
    // F14, 0.1.19 rerun: the FHIR catalog seeds SNOMED CT inactive, and a mapping offers only
    // active systems, so after a SNOMED import nothing could be mapped to it.
    const { s } = await store();
    const sys = await s.codingSystems.create({ systemCode: 'SCT', systemName: 'SNOMED CT', url: 'http://snomed.info/sct', systemVersion: '2026', active: false, publisherId: null });
    await s.codingSystems.activate(sys.id);
    const row = (await s.codingSystems.list()).find((c) => c.id === sys.id)!;
    expect(row).toMatchObject({ active: true, systemName: 'SNOMED CT', url: 'http://snomed.info/sct', systemVersion: '2026' });
    await s.codingSystems.activate(sys.id); // already on: no error
    await expect(s.codingSystems.activate('cs-missing')).rejects.toThrow(/not found/);
  });

  it('delete(id,{cascade}) removes an upload-created system + its concepts; protects a true seed', async () => {
    const { db, s } = await store();
    // upsertByUrl marks seeded=true (mirrors an uploaded system); give it a concept + an ingest job
    await s.codingSystems.upsertByUrl({ url: 'http://x.test', systemCode: 'X', systemName: 'X', systemVersion: null, publisherId: null });
    const id = (await s.codingSystems.getByUrl('http://x.test'))!.id;
    await db.insertInto('terminology_concepts').values({ system: 'http://x.test', code: 'a', display: 'A', status: 'ACTIVE' } as never).execute();
    await db.insertInto('terminology_ingest_jobs').values({ id: 'j1', system_type: 'loinc', coding_system_id: id, blob_key: 'k/a.zip', version: null, status: 'ready', active_key: null } as never).execute();
    // upload-created (has a job) → cascade delete succeeds and removes concepts
    await s.codingSystems.delete(id, { cascade: true });
    expect(await s.codingSystems.getByUrl('http://x.test')).toBeNull();
    const remaining = await db.selectFrom('terminology_concepts').selectAll().where('system', '=', 'http://x.test').execute();
    expect(remaining).toHaveLength(0);

    // a true seed (seeded, NO ingest job) is protected
    await s.codingSystems.upsertByUrl({ url: 'http://seed.test', systemCode: 'SD', systemName: 'SD', systemVersion: null, publisherId: null });
    const seedId = (await s.codingSystems.getByUrl('http://seed.test'))!.id;
    await expect(s.codingSystems.delete(seedId, { cascade: true })).rejects.toThrow(/system-managed coding system/i);
  });

  // ⛔ A system a FEATURE conjured is not a system seed. `upsertByUrl` hardcoded `seeded: true`, so
  // the coding system the facility import creates to hold one register's own added types could never
  // be deleted: the guard above refuses any seeded system with no ingest job, and a feature-created
  // one never has a job. Found by a live check, where the container survived deleting everything in
  // it. Every existing caller keeps the seeded default; only the caller that means it opts out.
  it('upsertByUrl({ seeded: false }) creates a system an operator can delete', async () => {
    const { db, s } = await store();
    await s.codingSystems.upsertByUrl({
      url: 'http://feature.test', systemCode: 'FEAT', systemName: 'Feature made this',
      systemVersion: null, publisherId: null, seeded: false,
    });
    const id = (await s.codingSystems.getByUrl('http://feature.test'))!.id;
    await db.insertInto('terminology_concepts')
      .values({ system: 'http://feature.test', code: 'a', display: 'A', status: 'ACTIVE' } as never).execute();

    await s.codingSystems.delete(id, { cascade: true });

    expect(await s.codingSystems.getByUrl('http://feature.test')).toBeNull();
    const remaining = await db.selectFrom('terminology_concepts').selectAll()
      .where('system', '=', 'http://feature.test').execute();
    expect(remaining).toHaveLength(0);
  });

  // ⛔ SELF-HEALING, on purpose. A row a buggy earlier version inserted as seeded stays undeletable
  // forever otherwise, because ON CONFLICT never rewrote the flag. An explicit `seeded` now updates
  // it, so the next add repairs the install. An OMITTED `seeded` still leaves the row alone, which
  // is what keeps a genuine install seed safe from any caller that does not mention it.
  it('upsertByUrl({ seeded: false }) repairs a row an earlier version inserted as seeded', async () => {
    const { s } = await store();
    await s.codingSystems.upsertByUrl({
      url: 'http://stuck.test', systemCode: 'STK', systemName: 'S', systemVersion: null, publisherId: null,
    });
    const id = (await s.codingSystems.getByUrl('http://stuck.test'))!.id;
    await expect(s.codingSystems.delete(id, { cascade: true })).rejects.toThrow(/system-managed/i);

    await s.codingSystems.upsertByUrl({
      url: 'http://stuck.test', systemCode: 'STK', systemName: 'S', systemVersion: null, publisherId: null, seeded: false,
    });

    await s.codingSystems.delete(id, { cascade: true });
    expect(await s.codingSystems.getByUrl('http://stuck.test')).toBeNull();
  });

  it('upsertByUrl leaves the flag alone when it is omitted, so a real seed stays protected', async () => {
    const { db, s } = await store();
    await s.codingSystems.upsertByUrl({
      url: 'http://seedagain.test', systemCode: 'SDA', systemName: 'S', systemVersion: null, publisherId: null,
    });
    const id = (await s.codingSystems.getByUrl('http://seedagain.test'))!.id;

    await s.codingSystems.upsertByUrl({
      url: 'http://seedagain.test', systemCode: 'SDA', systemName: 'S renamed', systemVersion: null, publisherId: null,
    });

    const row = await db.selectFrom('coding_systems').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
    expect(row.seeded).toBe(true);
    expect(row.system_name).toBe('S renamed');
  });

  it('upsertByUrl still defaults to seeded, so every existing caller is unchanged', async () => {
    const { s } = await store();
    await s.codingSystems.upsertByUrl({
      url: 'http://default.test', systemCode: 'DFT', systemName: 'D', systemVersion: null, publisherId: null,
    });
    const id = (await s.codingSystems.getByUrl('http://default.test'))!.id;

    await expect(s.codingSystems.delete(id, { cascade: true })).rejects.toThrow(/system-managed coding system/i);
  });

  describe('codingSystems.getByUrl', () => {
    it('returns the coding system for a known url, null when absent', async () => {
      const { s } = await store();
      expect(await s.codingSystems.getByUrl('http://loinc.org')).toBeNull();
      await s.codingSystems.upsertByUrl({ url: 'http://loinc.org', systemCode: 'LOINC', systemName: 'LOINC', systemVersion: null, publisherId: 'pub-loinc' });
      const cs = await s.codingSystems.getByUrl('http://loinc.org');
      expect(cs?.url).toBe('http://loinc.org');
      expect(cs?.systemCode).toBe('LOINC');
    });
  });

  describe('terms', () => {
    it('creates a term with structured properties and reads them back', async () => {
      const { s } = await store();
      const t = await s.terms.create({ system: 'http://x', code: 'AMP', display: 'Ampicillin', status: 'ACTIVE', shortName: 'Amp', class: 'ABX', unit: null, replacedBy: null, metadata: { rxnorm: '1' } });
      expect(t.shortName).toBe('Amp');
      expect(t.class).toBe('ABX');
      const page = await s.terms.search('http://x', { limit: 10, offset: 0 });
      expect(page.total).toBe(1);
      expect(page.rows[0].metadata).toEqual({ rxnorm: '1' });
      expect(page.rows[0].mappingCount).toBe(0);
    });
    it('updates and deletes a term', async () => {
      const { s } = await store();
      await s.terms.create({ system: 'http://x', code: 'AMP', display: 'A', status: 'ACTIVE', shortName: null, class: null, unit: null, replacedBy: null, metadata: null });
      const u = await s.terms.update('http://x', 'AMP', { system: 'http://x', code: 'AMP', display: 'Ampicillin', status: 'DRAFT', shortName: null, class: null, unit: null, replacedBy: null, metadata: null });
      expect(u.display).toBe('Ampicillin');
      expect(u.status).toBe('DRAFT');
      await s.terms.delete('http://x', 'AMP');
      expect((await s.terms.search('http://x', { limit: 10, offset: 0 })).total).toBe(0);
    });
    it('throws not-found on update/delete of a missing term', async () => {
      const { s } = await store();
      await expect(
        s.terms.update('http://x', 'NOPE', { system: 'http://x', code: 'NOPE', display: 'x', status: 'ACTIVE', shortName: null, class: null, unit: null, replacedBy: null, metadata: null }),
      ).rejects.toMatchObject({ kind: 'not-found' });
      await expect(s.terms.delete('http://x', 'NOPE')).rejects.toMatchObject({ kind: 'not-found' });
    });
    it('importRows upserts (re-import updates)', async () => {
      const { s } = await store();
      await s.terms.importRows([
        { system: 'http://x', code: 'AMP', display: 'Ampicillin', status: 'ACTIVE', properties: { class: 'ABX' } },
        { system: 'http://x', code: 'CIP', display: 'Cipro', status: 'ACTIVE', properties: null },
      ]);
      expect((await s.terms.search('http://x', { limit: 10, offset: 0 })).total).toBe(2);
      await s.terms.importRows([{ system: 'http://x', code: 'AMP', display: 'Ampicillin (updated)', status: 'DRAFT', properties: null }]);
      const page = await s.terms.search('http://x', { query: 'amp', limit: 10, offset: 0 });
      expect(page.total).toBe(1);
      expect(page.rows[0].display).toBe('Ampicillin (updated)');
      expect(page.rows[0].status).toBe('DRAFT');
    });
    it('search answers a LOINC concept\'s short name, class and unit from LOINC\'s own keys', async () => {
      const { db, s } = await store();
      // The keys `openldr terminology import loinc` writes (packages/terminology/src/loaders/loinc.ts).
      await db.insertInto('terminology_concepts').values({
        system: 'http://loinc.org', code: '2093-3', display: 'Cholesterol [Mass/volume] in Serum or Plasma', status: 'ACTIVE',
        properties: JSON.stringify({ SHORTNAME: 'Cholest SerPl-mCnc', CLASS: 'CHEM', EXAMPLE_UCUM_UNITS: 'mg/dL' }) as never,
      }).execute();
      const row = (await s.terms.search('http://loinc.org', { limit: 10, offset: 0 })).rows[0];
      expect([row?.shortName, row?.class, row?.unit]).toEqual(['Cholest SerPl-mCnc', 'CHEM', 'mg/dL']);
    });
    it('search filters by text and status', async () => {
      const { s } = await store();
      await s.terms.create({ system: 'http://x', code: 'AMP', display: 'Ampicillin', status: 'ACTIVE', shortName: null, class: null, unit: null, replacedBy: null, metadata: null });
      await s.terms.create({ system: 'http://x', code: 'CIP', display: 'Ciprofloxacin', status: 'DRAFT', shortName: null, class: null, unit: null, replacedBy: null, metadata: null });
      expect((await s.terms.search('http://x', { query: 'cipro', limit: 10, offset: 0 })).rows.map((r) => r.code)).toEqual(['CIP']);
      expect((await s.terms.search('http://x', { statuses: ['ACTIVE'], limit: 10, offset: 0 })).rows.map((r) => r.code)).toEqual(['AMP']);
    });

    // ⛔ The row class no route test can build. Every loader in @openldr/terminology writes
    // `status: null` on import, never an explicit 'ACTIVE' — organisms.ts:64, whonet.ts:42,
    // result-parameters.ts:70, generic.ts:39 — and the column is nullable with no default
    // (migrations/internal/007_terminology.ts:10). `terms.create` and the create route both
    // type `status` as a non-null TermStatus, so NO fixture built through them can hold NULL.
    // These two insert straight into the table instead.
    //
    // SQL `IN` never matches NULL, so a bare `status in ('ACTIVE')` drops every loader-fed
    // concept — the organism dictionary and the LOINC corpus included.
    async function loadedAndCurated() {
      const { db, s } = await store();
      // As a loader writes it: no status column value at all.
      await db.insertInto('terminology_concepts')
        .values({ system: 'http://x', code: 'ORG-1', display: 'Escherichia coli', status: null, properties: null })
        .execute();
      await s.terms.create({ system: 'http://x', code: 'DEP-1', display: 'Retired code', status: 'DEPRECATED', shortName: null, class: null, unit: null, replacedBy: null, metadata: null });
      return s;
    }

    it('asking for ACTIVE also returns a loader-imported concept whose status is NULL', async () => {
      const s = await loadedAndCurated();
      const page = await s.terms.search('http://x', { statuses: ['ACTIVE'], limit: 10, offset: 0 });
      expect(page.rows.map((r) => r.code)).toEqual(['ORG-1']);
      // `total` drives the picker's pagination, so the count has to agree with the rows.
      expect(page.total).toBe(1);
    });

    it('asking for DEPRECATED alone does NOT return the NULL-status rows', async () => {
      const s = await loadedAndCurated();
      const page = await s.terms.search('http://x', { statuses: ['DEPRECATED'], limit: 10, offset: 0 });
      expect(page.rows.map((r) => r.code)).toEqual(['DEP-1']);
      expect(page.total).toBe(1);
    });

    describe('for the builder suggested codes', () => {
      const base = { status: 'ACTIVE' as const, shortName: null, class: null, unit: null, replacedBy: null };
      const TAG = { addedBy: 'code-suggestion' };

      it('existing returns only the pairs CE holds', async () => {
        const { s } = await store();
        await s.terms.create({ system: 'http://x', code: 'AMP', display: 'Ampicillin', ...base, metadata: null });
        expect(await s.terms.existing([
          { system: 'http://x', code: 'AMP' },
          { system: 'http://x', code: 'GEN' },
          { system: 'http://y', code: 'AMP' },
        ])).toEqual([{ system: 'http://x', code: 'AMP' }]);
        expect(await s.terms.existing([])).toEqual([]);
      });

      it('createIfAbsent adds a missing term with its tag', async () => {
        const { s } = await store();
        const t = await s.terms.createIfAbsent({ system: 'http://x', code: 'GEN', display: 'Gentamicin', ...base, metadata: TAG });
        expect(t).toMatchObject({ system: 'http://x', code: 'GEN', display: 'Gentamicin', status: 'ACTIVE', metadata: TAG });
      });

      it('createIfAbsent never overwrites a curated term', async () => {
        const { s } = await store();
        await s.terms.create({ system: 'http://x', code: 'AMP', display: 'Ampicillin', ...base, metadata: null });
        expect(await s.terms.createIfAbsent({ system: 'http://x', code: 'AMP', display: 'AMP', ...base, metadata: TAG })).toBeNull();
        const { rows } = await s.terms.search('http://x', { limit: 10, offset: 0 });
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ display: 'Ampicillin', metadata: null });
      });

      it('deleteIfAddedBy deletes only a term carrying the tag', async () => {
        const { s } = await store();
        await s.terms.create({ system: 'http://x', code: 'AMP', display: 'Ampicillin', ...base, metadata: null });
        await s.terms.createIfAbsent({ system: 'http://x', code: 'GEN', display: 'Gentamicin', ...base, metadata: TAG });
        expect(await s.terms.deleteIfAddedBy('http://x', 'AMP', 'code-suggestion')).toBe(false);
        expect(await s.terms.deleteIfAddedBy('http://x', 'NOPE', 'code-suggestion')).toBe(false);
        expect(await s.terms.deleteIfAddedBy('http://x', 'GEN', 'code-suggestion')).toBe(true);
        const { rows } = await s.terms.search('http://x', { limit: 10, offset: 0 });
        expect(rows.map((r) => r.code)).toEqual(['AMP']);
      });
    });
  });

  // A loader, an ontology build or the facility scan writes property keys the Terminology page
  // knows nothing about: LOINC's axis parts, the AMR `organism_type`, the facility scan's
  // firstSeen. An edit used to replace the whole blob with the page's five fields, dropping them.
  describe('terms keep the properties an edit does not manage', () => {
    const edit = {
      system: 'http://x', code: 'ECO', display: 'Escherichia coli', status: 'ACTIVE' as const,
      shortName: null, class: null, unit: null, replacedBy: null, metadata: null,
    };

    async function seeded(properties: Record<string, unknown>) {
      const { db, s } = await store();
      await db.insertInto('terminology_concepts').values({
        system: 'http://x', code: 'ECO', display: 'E. coli', status: 'ACTIVE',
        properties: JSON.stringify(properties) as never,
      }).execute();
      return { db, s };
    }

    async function stored(db: Kysely<InternalSchema>): Promise<unknown> {
      const row = await db.selectFrom('terminology_concepts').select('properties')
        .where('system', '=', 'http://x').where('code', '=', 'ECO').executeTakeFirstOrThrow();
      return typeof row.properties === 'string' ? JSON.parse(row.properties) : row.properties;
    }

    it('patch changes only the fields given, and keeps every other key and field', async () => {
      const { db, s } = await seeded({ organism_type: 'bacteria', shortName: 'Ec', class: 'GNB' });
      const t = await s.terms.patch('http://x', 'ECO', { unit: 'mg' });
      expect(t).toMatchObject({ display: 'E. coli', status: 'ACTIVE', shortName: 'Ec', class: 'GNB', unit: 'mg' });
      expect(await stored(db)).toEqual({ organism_type: 'bacteria', shortName: 'Ec', class: 'GNB', unit: 'mg' });
      await s.terms.patch('http://x', 'ECO', { display: 'Escherichia coli', status: 'DEPRECATED' });
      expect(await stored(db)).toEqual({ organism_type: 'bacteria', shortName: 'Ec', class: 'GNB', unit: 'mg' });
      expect((await s.terms.search('http://x', { limit: 5, offset: 0 })).rows[0]).toMatchObject({ display: 'Escherichia coli', status: 'DEPRECATED' });
    });

    it('patch clears a field given as null, and stores null when nothing is left', async () => {
      const { db, s } = await seeded({ shortName: 'Ec' });
      await s.terms.patch('http://x', 'ECO', { shortName: null });
      expect(await stored(db)).toBeNull();
    });

    it('patch refuses an empty change and a missing term', async () => {
      const { s } = await seeded({});
      await expect(s.terms.patch('http://x', 'ECO', {})).rejects.toMatchObject({ kind: 'conflict' });
      await expect(s.terms.patch('http://x', 'NOPE', { display: 'x' })).rejects.toMatchObject({ kind: 'not-found' });
    });

    it('update keeps unknown keys through a display-only edit', async () => {
      const { db, s } = await seeded({ organism_type: 'bacteria', SYSTEM: 'Ser/Plas' });
      await s.terms.update('http://x', 'ECO', edit);
      expect(await stored(db)).toEqual({ organism_type: 'bacteria', SYSTEM: 'Ser/Plas' });
    });

    it('update writes the managed fields over the unknown ones', async () => {
      const { db, s } = await seeded({ organism_type: 'bacteria', shortName: 'Old' });
      await s.terms.update('http://x', 'ECO', { ...edit, shortName: 'New' });
      expect(await stored(db)).toEqual({ organism_type: 'bacteria', shortName: 'New' });
    });

    it('update clears a managed field the edit leaves empty', async () => {
      const { db, s } = await seeded({ organism_type: 'bacteria', shortName: 'Old' });
      await s.terms.update('http://x', 'ECO', edit);
      expect(await stored(db)).toEqual({ organism_type: 'bacteria' });
    });

    it('update stores null when nothing is left', async () => {
      const { db, s } = await seeded({ shortName: 'Old' });
      await s.terms.update('http://x', 'ECO', edit);
      expect(await stored(db)).toBeNull();
    });

    it('create on an existing entry keeps unknown keys', async () => {
      const { db, s } = await seeded({ organism_type: 'bacteria' });
      await s.terms.create({ ...edit, class: 'GNB' });
      expect(await stored(db)).toEqual({ organism_type: 'bacteria', class: 'GNB' });
    });

    it('create of a new entry stores only the managed fields', async () => {
      const { db, s } = await store();
      await s.terms.create({ ...edit, shortName: 'E. coli' });
      expect(await stored(db)).toEqual({ shortName: 'E. coli' });
    });
  });

  describe('termMappings', () => {
    it('creates a mapping, projects into concept_map_elements, and auto-creates a DRAFT target concept', async () => {
      const { db, s } = await store();
      await s.terms.create({ system: 'http://x', code: 'AMP', display: 'Ampicillin', status: 'ACTIVE', shortName: null, class: null, unit: null, replacedBy: null, metadata: null });
      const res = await s.termMappings.create({ fromSystem: 'http://x', fromCode: 'AMP', toSystem: 'http://loinc.org', toCode: '101477-8', toDisplay: 'Ampicillin susceptibility', mapType: 'SAME-AS', relationship: null, owner: null, isActive: true });
      expect(res.draftCreated).toBe(true);
      const proj = await db.selectFrom('concept_map_elements').selectAll().where('source_system', '=', 'http://x').where('source_code', '=', 'AMP').execute();
      expect(proj).toHaveLength(1);
      expect(proj[0].target_code).toBe('101477-8');
      expect(proj[0].equivalence).toBe('SAME-AS');
      const draft = await db.selectFrom('terminology_concepts').selectAll().where('system', '=', 'http://loinc.org').where('code', '=', '101477-8').executeTakeFirst();
      expect(draft?.status).toBe('DRAFT');
      expect(await s.termMappings.listOutgoing('http://x', 'AMP')).toHaveLength(1);
      expect(await s.termMappings.listReverse('http://loinc.org', '101477-8')).toHaveLength(1);
    });
    it('does not create a draft when the target concept already exists', async () => {
      const { s } = await store();
      await s.terms.create({ system: 'http://y', code: 'Z', display: 'Zed', status: 'ACTIVE', shortName: null, class: null, unit: null, replacedBy: null, metadata: null });
      const res = await s.termMappings.create({ fromSystem: 'http://x', fromCode: 'AMP', toSystem: 'http://y', toCode: 'Z', toDisplay: 'Zed', mapType: 'RELATED-TO', relationship: null, owner: null, isActive: true });
      expect(res.draftCreated).toBe(false);
    });
    it('delete removes the mapping and its projection', async () => {
      const { db, s } = await store();
      const res = await s.termMappings.create({ fromSystem: 'http://x', fromCode: 'AMP', toSystem: 'http://y', toCode: 'Z', toDisplay: null, mapType: 'RELATED-TO', relationship: null, owner: null, isActive: true });
      await s.termMappings.delete(res.mapping.id);
      expect(await db.selectFrom('concept_map_elements').selectAll().where('source_code', '=', 'AMP').execute()).toHaveLength(0);
      expect(await db.selectFrom('term_mappings').selectAll().execute()).toHaveLength(0);
    });
    it('update repoints the projection', async () => {
      const { db, s } = await store();
      const res = await s.termMappings.create({ fromSystem: 'http://x', fromCode: 'AMP', toSystem: 'http://y', toCode: 'Z', toDisplay: null, mapType: 'SAME-AS', relationship: null, owner: null, isActive: true });
      await s.termMappings.update(res.mapping.id, { fromSystem: 'http://x', fromCode: 'AMP', toSystem: 'http://y', toCode: 'Z2', toDisplay: 'Z2', mapType: 'NARROWER-THAN', relationship: null, owner: null, isActive: true });
      const proj = await db.selectFrom('concept_map_elements').selectAll().where('source_code', '=', 'AMP').execute();
      expect(proj).toHaveLength(1);
      expect(proj[0].target_code).toBe('Z2');
      expect(proj[0].equivalence).toBe('NARROWER-THAN');
    });
    // ⛔ Deactivating through `update` must take the mirror row with it. `sync-serve.ts` publishes
    // `concept_map_elements` as the local FHIR ConceptMap, so a re-inserted mirror says a mapping is
    // live when it is not. Migration 078 exists to clear exactly that drift out of older installs.
    it('update with isActive false removes the projection and does not re-add it', async () => {
      const { db, s } = await store();
      const res = await s.termMappings.create({ fromSystem: 'http://x', fromCode: 'AMP', toSystem: 'http://y', toCode: 'Z', toDisplay: null, mapType: 'SAME-AS', relationship: null, owner: null, isActive: true });
      await s.termMappings.update(res.mapping.id, { fromSystem: 'http://x', fromCode: 'AMP', toSystem: 'http://y', toCode: 'Z', toDisplay: null, mapType: 'SAME-AS', relationship: null, owner: null, isActive: false });
      expect(await db.selectFrom('concept_map_elements').selectAll().where('source_code', '=', 'AMP').execute()).toHaveLength(0);
      expect((await db.selectFrom('term_mappings').select(['is_active']).where('id', '=', res.mapping.id).execute())[0].is_active).toBe(false);
    });

    it('update with isActive true still leaves exactly one projection row', async () => {
      const { db, s } = await store();
      const res = await s.termMappings.create({ fromSystem: 'http://x', fromCode: 'AMP', toSystem: 'http://y', toCode: 'Z', toDisplay: null, mapType: 'SAME-AS', relationship: null, owner: null, isActive: true });
      await s.termMappings.update(res.mapping.id, { fromSystem: 'http://x', fromCode: 'AMP', toSystem: 'http://y', toCode: 'Z', toDisplay: 'Zed', mapType: 'SAME-AS', relationship: null, owner: null, isActive: true });
      expect(await db.selectFrom('concept_map_elements').selectAll().where('source_code', '=', 'AMP').execute()).toHaveLength(1);
    });

    it('throws not-found on update of a missing mapping', async () => {
      const { s } = await store();
      await expect(
        s.termMappings.update('no-such', { fromSystem: 'http://x', fromCode: 'A', toSystem: 'http://y', toCode: 'B', toDisplay: null, mapType: 'SAME-AS', relationship: null, owner: null, isActive: true }),
      ).rejects.toMatchObject({ kind: 'not-found' });
    });

    // ── facilities-phase-0 Task 11: `saveExclusive` ───────────────────────────────────────────
    //
    // The single-active-mapping writer. Its scope predicate — active AND `to_system` = the input's
    // AND `map_type` = the input's, keyed on `(from_system, from_code)` — is deliberately the same
    // predicate the partial unique index in the NEXT task enforces in the database, so the two
    // agree on what the invariant is rather than each inventing one.
    //
    // ⚠ These tests exercise the store generically (`obs`/`reg` are stand-in system urls). Only
    // ONE caller uses this method today: the terminology mapping routes, and only when the target
    // system is FACILITY_REGISTRY_SYSTEM (apps/server/src/terminology-admin-routes.ts). Nothing
    // here claims the method is facility-specific — the facility scoping lives at that call site.
    const exclusiveInput = (toCode: string, over: Partial<TermMappingInput> = {}): TermMappingInput => ({
      fromSystem: 'obs', fromCode: 'BALAB', toSystem: 'reg', toCode,
      toDisplay: null, mapType: 'SAME-AS', relationship: null, owner: null, isActive: true, ...over,
    });

    it('saveExclusive supersedes the previously active mapping in the same scope', async () => {
      const { db, s } = await store();
      const first = await s.termMappings.saveExclusive(exclusiveInput('L-1'));
      const second = await s.termMappings.saveExclusive(exclusiveInput('L-2'));

      expect(second.superseded).toEqual([first.mapping.id]);
      expect(await db.selectFrom('term_mappings').select(['id', 'to_code', 'is_active']).orderBy('to_code').execute())
        .toEqual([
          { id: first.mapping.id, to_code: 'L-1', is_active: false },
          { id: second.mapping.id, to_code: 'L-2', is_active: true },
        ]);
    });

    // ⛔ A re-save of the SAME target is NOT a conflict and must not be superseded into a second
    // row: two rows naming the same facility resolve identically (see facility-reconcile.ts —
    // ambiguity counts DISTINCT TARGETS, not rows), but they still violate the
    // `(from_system, from_code)` uniqueness the next task's index imposes. So the existing row is
    // reused and rewritten in place: one row, still active, nothing left deactivated behind it.
    it('saveExclusive re-saving the SAME target reuses the row rather than leaving a duplicate', async () => {
      const { db, s } = await store();
      const first = await s.termMappings.saveExclusive(exclusiveInput('L-1'));
      const again = await s.termMappings.saveExclusive(exclusiveInput('L-1', { toDisplay: 'Lab One' }));

      expect(again.mapping.id).toBe(first.mapping.id);
      expect(again.superseded).toEqual([]);
      const rows = await db.selectFrom('term_mappings').select(['id', 'to_code', 'to_display', 'is_active']).execute();
      expect(rows).toEqual([{ id: first.mapping.id, to_code: 'L-1', to_display: 'Lab One', is_active: true }]);
      // The mirror follows too — one element, not one per save.
      expect(await db.selectFrom('concept_map_elements').selectAll().where('source_code', '=', 'BALAB').execute())
        .toHaveLength(1);
    });

    // ⛔ Superseding a row must take its `concept_map_elements` mirror with it. The mirror is what
    // `sync-serve.ts` exports as the FHIR ConceptMap, so leaving it behind ships the observed string
    // as resolving to BOTH facilities — exactly the ambiguity this writer exists to remove — and
    // re-accumulates the drift migration 078 just cleaned out of existing installs.
    it('saveExclusive takes the superseded row’s mirror element with it', async () => {
      const { db, s } = await store();
      await s.termMappings.saveExclusive(exclusiveInput('L-1'));
      await s.termMappings.saveExclusive(exclusiveInput('L-2'));

      expect(await db.selectFrom('concept_map_elements').select(['target_code']).where('source_code', '=', 'BALAB').execute())
        .toEqual([{ target_code: 'L-2' }]);
    });

    it('saveExclusive with an id takes the superseded competitor’s mirror element too', async () => {
      const { db, s } = await store();
      await s.termMappings.create(exclusiveInput('L-1'));
      const b = await s.termMappings.create(exclusiveInput('L-2'));

      await s.termMappings.saveExclusive(exclusiveInput('L-3'), { id: b.mapping.id });

      expect(await db.selectFrom('concept_map_elements').select(['target_code']).where('source_code', '=', 'BALAB').execute())
        .toEqual([{ target_code: 'L-3' }]);
    });

    it('saveExclusive supersedes only its OWN (toSystem, mapType) scope', async () => {
      const { db, s } = await store();
      // A different map_type onto the same target system, and a SAME-AS onto a different target
      // system: both are outside the scope this write claims, and neither may be deactivated.
      const otherType = await s.termMappings.create(exclusiveInput('L-9', { mapType: 'RELATED-TO' }));
      const otherSystem = await s.termMappings.create(exclusiveInput('N-9', { toSystem: 'national' }));

      const saved = await s.termMappings.saveExclusive(exclusiveInput('L-1'));

      expect(saved.superseded).toEqual([]);
      // All three stay active: the two out-of-scope rows plus the one this write just created.
      const stillActive = await db.selectFrom('term_mappings').select(['id']).where('is_active', '=', true).execute();
      expect(stillActive.map((r) => r.id).sort())
        .toEqual([otherType.mapping.id, otherSystem.mapping.id, saved.mapping.id].sort());
    });

    // The route's PUT path: the operator edits an EXISTING mapping row. Two competing actives are
    // seeded through the plain `create` writer because that is exactly what a pre-index install can
    // already be holding (and what `reference-apply.ts` can still deliver from central sync).
    it('saveExclusive with an id retargets that row and supersedes the competing active one', async () => {
      const { db, s } = await store();
      const a = await s.termMappings.create(exclusiveInput('L-1'));
      const b = await s.termMappings.create(exclusiveInput('L-2'));

      const saved = await s.termMappings.saveExclusive(exclusiveInput('L-3'), { id: b.mapping.id });

      expect(saved.mapping.id).toBe(b.mapping.id);
      expect(saved.superseded).toEqual([a.mapping.id]);
      expect(await db.selectFrom('term_mappings').select(['id', 'to_code']).where('is_active', '=', true).execute())
        .toEqual([{ id: b.mapping.id, to_code: 'L-3' }]);
    });

    // ⛔ Same contract as `update`: an edit retargets what a term maps TO, never which term is
    // being mapped. Without this, a PUT body carrying a wrong `fromSystem`/`fromCode` would move
    // an operator's mapping onto a different observed string — a power the route never had.
    it('saveExclusive with an id ignores the submitted source term, like update does', async () => {
      const { db, s } = await store();
      const a = await s.termMappings.create(exclusiveInput('L-1'));

      await s.termMappings.saveExclusive(exclusiveInput('L-2', { fromCode: 'SOMEWHERE-ELSE' }), { id: a.mapping.id });

      expect(await db.selectFrom('term_mappings').select(['from_code', 'to_code']).execute())
        .toEqual([{ from_code: 'BALAB', to_code: 'L-2' }]);
    });

    it('saveExclusive throws not-found for an id that does not exist', async () => {
      const { s } = await store();
      await expect(s.termMappings.saveExclusive(exclusiveInput('L-1'), { id: 'no-such' }))
        .rejects.toMatchObject({ kind: 'not-found' });
    });

    // ⛔ An INACTIVE write supersedes nothing: the index the next task adds is scoped to active rows
    // only, so a row being written inactive cannot displace the one active row that satisfies it.
    it('saveExclusive writing an INACTIVE mapping supersedes nothing', async () => {
      const { db, s } = await store();
      const first = await s.termMappings.saveExclusive(exclusiveInput('L-1'));
      const second = await s.termMappings.saveExclusive(exclusiveInput('L-2', { isActive: false }));

      expect(second.superseded).toEqual([]);
      expect(await db.selectFrom('term_mappings').select(['id']).where('is_active', '=', true).execute())
        .toEqual([{ id: first.mapping.id }]);
    });
  });

  describe('valueSets namespace', () => {
    it('saves (insert), expands enumerated concepts, and lists with codeCount', async () => {
      const { s: admin, db } = await store();
      await db.insertInto('terminology_concepts').values([
        { system: 's1', code: 'A', display: 'Alpha', status: 'ACTIVE', properties: null },
        { system: 's1', code: 'B', display: 'Beta', status: 'ACTIVE', properties: null },
      ] as never).execute();

      const saved = await admin.valueSets.save({
        url: 'urn:test:vs', version: null, name: null, title: 'My set', status: 'active',
        experimental: false, description: null, publisherId: 'pub-test',
        compose: { include: [{ system: 's1', concept: [{ code: 'A' }, { code: 'B' }] }] },
      });
      expect(saved.id).toMatch(/^vs-/);

      const list = await admin.valueSets.list('pub-test');
      expect(list).toHaveLength(1);
      expect(list[0]!.codeCount).toBe(2);
      expect(list[0]!.primarySystem).toBe('s1');
    });

    // Found on the dev check of 2026-11-22: a single ValueSet imported from a file was stored with
    // no publisher, and studio lists value sets by publisher, so it never showed anywhere.
    it('lists a single imported FHIR ValueSet under the publisher it was imported into', async () => {
      const { s: admin } = await store();
      const saved = await admin.valueSets.importFhir(
        { resourceType: 'ValueSet', url: 'urn:example:vs', title: 'Example tests', status: 'draft', compose: { include: [] } },
        { publisherId: 'pub-system' },
      );
      expect(saved.publisherId).toBe('pub-system');
      expect((await admin.valueSets.list('pub-system')).map((v) => v.url)).toContain('urn:example:vs');
    });

    it('updates by url (no duplicate row) and rejects immutable edits', async () => {
      const { s: admin, db } = await store();
      const a = await admin.valueSets.save({ url: 'urn:test:vs', version: null, name: null, title: 'v1', status: 'draft', experimental: false, description: null, compose: { include: [] } });
      const b = await admin.valueSets.save({ url: 'urn:test:vs', version: null, name: null, title: 'v2', status: 'draft', experimental: false, description: null, compose: { include: [] } });
      expect(b.id).toBe(a.id);
      expect(await admin.valueSets.getByUrl('urn:test:vs')).toMatchObject({ id: a.id });

      await db.updateTable('value_sets').set({ immutable: true }).where('id', '=', a.id).execute();
      await expect(admin.valueSets.save({ url: 'urn:test:vs', version: null, name: null, title: 'v3', status: 'draft', experimental: false, description: null, compose: { include: [] } }))
        .rejects.toMatchObject({ kind: 'conflict' });
    });

    // Task 4 (S2b) review fix: every @openldr/terminology loader (result-parameters, organisms,
    // whonet, the generic loader) writes `status: null` on imported concepts by design. `termRow`
    // already treats NULL as 'ACTIVE' for display (see the comment there); `vsDeps.listSystemConcepts`
    // and `vsDeps.filterConcepts` used to be the outliers, gating `activeOnly` on `status = 'ACTIVE'`
    // exactly, which silently excluded every loader-fed concept. They now accept NULL too, but a real
    // non-active status (DEPRECATED here) must still be excluded — otherwise there would be no way to
    // retire a concept out of an intensional ValueSet by status.
    // ⛔ THE EXPANSION CACHE WRITE MUST TOLERATE A CONCURRENT ONE. `writeExpansionCache` did a bare
    // `delete` followed by a plain `insert`, with no conflict clause and no transaction, so two
    // expansions running at once could interleave into
    //
    //     duplicate key value violates unique constraint "valueset_expansions_pk"
    //
    // The facility import's value-mapping panel fetches one field at a time in PARALLEL, and each
    // request expands that field's bound value set, so it hit this on an ordinary import: Level came
    // back 500 while Status came back fine. Its sibling `insertExpansionRows` has always used
    // `onConflict(...).doNothing()`; this pins that the cache write is equally tolerant.
    //
    // pg-mem runs serially and cannot interleave two real transactions, so this drives the same
    // collision deterministically instead: expand once, leave those rows in place, and expand again.
    // The bare insert throws on the second call; a conflict-tolerant one does not.
    it('⛔ re-expands over an already-populated cache without a duplicate-key error', async () => {
      const { s: admin, db } = await store();
      await db.insertInto('terminology_concepts').values([
        { system: 's1', code: 'A', display: 'Alpha', status: 'ACTIVE' },
        { system: 's1', code: 'B', display: 'Beta', status: 'ACTIVE' },
      ] as never).execute();

      const vs = await admin.valueSets.save({
        url: 'urn:test:vs-reexpand', version: null, name: null, title: 'reexpand', status: 'active',
        experimental: false, description: null,
        compose: { include: [{ system: 's1' }] },
      });

      // The rows the first expansion wrote are still there. A second expansion must not collide
      // with them, which is what a concurrent second request effectively does.
      await expect(admin.valueSets.expand(vs.id)).resolves.toBeTruthy();
      await expect(admin.valueSets.expand(vs.id)).resolves.toBeTruthy();

      const codes = (await db.selectFrom('valueset_expansions').select('code')
        .where('value_set_id', '=', vs.id).orderBy('code').execute()).map((c) => c.code);
      expect(codes).toEqual(['A', 'B']);
    });

    it('activeOnly expansion includes NULL-status concepts but still excludes DEPRECATED ones', async () => {
      const { s: admin, db } = await store();
      await db.insertInto('terminology_concepts').values([
        { system: 's1', code: 'A', display: 'Alpha', status: null, properties: JSON.stringify({ result_role: 'result' }) },
        { system: 's1', code: 'B', display: 'Beta', status: 'DEPRECATED', properties: JSON.stringify({ result_role: 'result' }) },
      ] as never).execute();

      // listSystemConcepts path: whole-system include, no concept/filter (mirrors migration 069's
      // 'result-observation' set).
      const wholeSystem = await admin.valueSets.save({
        url: 'urn:test:vs-whole', version: null, name: null, title: 'whole', status: 'active',
        experimental: false, description: null,
        compose: { include: [{ system: 's1' }] },
      });
      const wholeCodes = (await db.selectFrom('valueset_expansions').select('code')
        .where('value_set_id', '=', wholeSystem.id).orderBy('code').execute()).map((c) => c.code);
      expect(wholeCodes).toEqual(['A']);

      // filterConcepts path: property filter (mirrors migration 069's 'reportable-result' set).
      const filtered = await admin.valueSets.save({
        url: 'urn:test:vs-filtered', version: null, name: null, title: 'filtered', status: 'active',
        experimental: false, description: null,
        compose: { include: [{ system: 's1', filter: [{ property: 'result_role', op: '=', value: 'result' }] }] },
      });
      const filteredCodes = (await db.selectFrom('valueset_expansions').select('code')
        .where('value_set_id', '=', filtered.id).orderBy('code').execute()).map((c) => c.code);
      expect(filteredCodes).toEqual(['A']);
    });

    it('duplicates into an editable copy', async () => {
      const { s: admin } = await store();
      const a = await admin.valueSets.save({ url: 'urn:test:vs', version: null, name: null, title: 'orig', status: 'active', experimental: false, description: null, compose: { include: [] } });
      const dup = await admin.valueSets.duplicate(a.id);
      expect(dup.id).not.toBe(a.id);
      expect(dup.url).toBe('urn:test:vs-copy');
      expect(dup.immutable).toBe(false);
    });

    it('deletes (cascades the expansion cache)', async () => {
      const { s: admin, db } = await store();
      await db.insertInto('terminology_concepts').values([{ system: 's1', code: 'A', display: 'Alpha', status: 'ACTIVE', properties: null }] as never).execute();
      const a = await admin.valueSets.save({ url: 'urn:test:vs', version: null, name: null, title: 't', status: 'active', experimental: false, description: null, compose: { include: [{ system: 's1', concept: [{ code: 'A' }] }] } });
      await admin.valueSets.delete(a.id);
      await expect(admin.valueSets.get(a.id)).rejects.toMatchObject({ kind: 'not-found' });
      const exp = await db.selectFrom('valueset_expansions').selectAll().where('value_set_id', '=', a.id).execute();
      expect(exp).toHaveLength(0);
    });

    it('throws not-found on get/delete of a missing id', async () => {
      const { s: admin } = await store();
      await expect(admin.valueSets.get('vs-nope')).rejects.toMatchObject({ kind: 'not-found' });
      await expect(admin.valueSets.delete('vs-nope')).rejects.toMatchObject({ kind: 'not-found' });
    });

    it('imports a Corlix compact FHIR ValueSet catalog with cached expansions', async () => {
      const { s: admin, db } = await store();
      const result = await admin.valueSets.importFhirCatalog({
        version: 'R4',
        valueSets: [{
          url: 'http://hl7.org/fhir/ValueSet/administrative-gender',
          version: '4.0.1',
          name: 'AdministrativeGender',
          title: 'AdministrativeGender',
          status: 'active',
          experimental: false,
          description: 'Gender.',
          compose: { include: [{ system: 'http://hl7.org/fhir/administrative-gender' }] },
          expansion: [
            { system: 'http://hl7.org/fhir/administrative-gender', code: 'male', display: 'Male' },
            { system: 'http://hl7.org/fhir/administrative-gender', code: 'female', display: 'Female' },
          ],
          primarySystem: 'http://hl7.org/fhir/administrative-gender',
        }],
        codeSystems: [{
          url: 'http://hl7.org/fhir/administrative-gender',
          name: 'AdministrativeGender',
          title: 'AdministrativeGender',
        }],
      });

      expect(result).toMatchObject({ imported: 1, skipped: 0 });
      const saved = await admin.valueSets.getByUrl('http://hl7.org/fhir/ValueSet/administrative-gender');
      expect(saved).toMatchObject({
        title: 'AdministrativeGender',
        immutable: true,
        category: 'FHIR R4',
        publisherId: 'pub-hl7-fhir',
        codeCount: 2,
        primarySystem: 'http://hl7.org/fhir/administrative-gender',
      });
      const expansions = await db.selectFrom('valueset_expansions').select(['system_url', 'code', 'display']).where('value_set_id', '=', saved!.id).orderBy('code').execute();
      expect(expansions).toEqual([
        { system_url: 'http://hl7.org/fhir/administrative-gender', code: 'female', display: 'Female' },
        { system_url: 'http://hl7.org/fhir/administrative-gender', code: 'male', display: 'Male' },
      ]);
      expect((await admin.codingSystems.list()).find((s) => s.url === 'http://hl7.org/fhir/administrative-gender')).toMatchObject({
        systemName: 'AdministrativeGender',
        active: false,
        publisherId: 'pub-hl7-fhir',
      });

      await expect(admin.valueSets.importFhirCatalog({
        version: 'R4',
        valueSets: [{ url: 'http://hl7.org/fhir/ValueSet/administrative-gender', compose: { include: [] } }],
        codeSystems: [],
      })).resolves.toMatchObject({ imported: 0, skipped: 1 });
    });

    it('expandUnsaved works the codes out in memory and writes no stored codes', async () => {
      const { s: admin, db } = await store();
      await db.insertInto('terminology_concepts').values([
        { system: 's1', code: 'A', display: 'Alpha', status: 'ACTIVE' },
      ] as never).execute();
      const vs = await admin.valueSets.save({
        url: 'urn:test:vs-unsaved', version: null, name: null, title: 'unsaved', status: 'active',
        experimental: false, description: null, compose: { include: [{ system: 's1' }] },
      });
      const before = await db.selectFrom('valueset_expansions').selectAll().where('value_set_id', '=', vs.id).execute();
      // A term added after the save: the in-memory result has it, the stored codes do not.
      await db.insertInto('terminology_concepts').values([{ system: 's1', code: 'B', display: 'Beta', status: 'ACTIVE' }] as never).execute();

      const r = await admin.valueSets.expandUnsaved(vs.id);
      expect(r.codes.map((c) => c.code)).toEqual(['A', 'B']);
      expect(await db.selectFrom('valueset_expansions').selectAll().where('value_set_id', '=', vs.id).execute()).toEqual(before);
    });

    it('storedCodes reads the stored active codes in order, and never recomputes', async () => {
      const { s: admin, db } = await store();
      await db.insertInto('terminology_concepts').values([
        { system: 's1', code: 'B', display: 'Beta', status: 'ACTIVE' },
        { system: 's1', code: 'A', display: 'Alpha', status: 'ACTIVE' },
      ] as never).execute();
      const vs = await admin.valueSets.save({
        url: 'urn:test:vs-stored', version: null, name: null, title: 'stored', status: 'active',
        experimental: false, description: null, compose: { include: [{ system: 's1' }] },
      });
      await db.insertInto('valueset_expansions')
        .values({ value_set_id: vs.id, system_url: 's1', code: 'C', display: 'Gone', inactive: true } as never).execute();
      // A term removed after the expansion stays in the stored codes. A recompute would drop it.
      await db.deleteFrom('terminology_concepts').where('system', '=', 's1').where('code', '=', 'B').execute();

      expect(await admin.valueSets.storedCodes(vs.id)).toEqual([
        { system: 's1', code: 'A', display: 'Alpha' },
        { system: 's1', code: 'B', display: 'Beta' },
      ]);
    });
  });

  // Distributed sync S3: terminology-metadata writes emit reference_change_log rows when the
  // store is constructed WITH a capture (mirrors the S2 config-store capture pattern).
  describe('reference-change capture', () => {
    async function capturingStore() {
      const db = await makeMigratedDb();
      return { db, s: createTerminologyAdminStore(db, undefined, referenceCapture) };
    }
    const logRows = (db: Kysely<InternalSchema>, entityType: string) =>
      db.selectFrom('reference_change_log').selectAll().where('entity_type', '=', entityType).orderBy('seq').execute();

    it('captures publisher create (upsert), update (upsert), and delete', async () => {
      const { db, s } = await capturingStore();
      const p = await s.publishers.create({ name: 'My Lab', role: 'local', icon: '🧪' });
      let rows = await logRows(db, 'publisher');
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ entity_id: p.id, op: 'upsert' });
      expect(rows[0].content_hash).toMatch(/^[0-9a-f]{64}$/);
      const createHash = rows[0].content_hash;

      await s.publishers.update(p.id, { name: 'My Lab 2', role: 'external', icon: null });
      rows = await logRows(db, 'publisher');
      expect(rows).toHaveLength(2);
      expect(rows[1]).toMatchObject({ entity_id: p.id, op: 'upsert' });
      expect(rows[1].content_hash).not.toBe(createHash); // content changed → new hash

      await s.publishers.delete(p.id);
      rows = await logRows(db, 'publisher');
      expect(rows).toHaveLength(3);
      expect(rows[2]).toMatchObject({ entity_id: p.id, op: 'delete', content_hash: null });
    });

    it('captures activate once, and not again when the system is already on', async () => {
      const { db, s } = await capturingStore();
      const sys = await s.codingSystems.create({ systemCode: 'SCT', systemName: 'SNOMED CT', url: 'http://snomed.info/sct', active: false, publisherId: null });
      const before = (await logRows(db, 'coding_system')).length;
      await s.codingSystems.activate(sys.id);
      await s.codingSystems.activate(sys.id);
      const rows = await logRows(db, 'coding_system');
      expect(rows).toHaveLength(before + 1);
      expect(rows.at(-1)).toMatchObject({ entity_id: sys.id, op: 'upsert' });
    });

    it('is idempotent: re-writing identical publisher content does not append a row', async () => {
      const { db, s } = await capturingStore();
      const p = await s.publishers.create({ name: 'Lab', role: 'local', icon: 'x' });
      await s.publishers.update(p.id, { name: 'Lab', role: 'local', icon: 'x' }); // same content
      expect(await logRows(db, 'publisher')).toHaveLength(1);
    });

    it('captures coding-system create/update/upsertByUrl (upsert) and delete', async () => {
      const { db, s } = await capturingStore();
      const cs = await s.codingSystems.create({ systemCode: 'X', systemName: 'X system', url: 'http://x.org', active: true, publisherId: null });
      let rows = await logRows(db, 'coding_system');
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ entity_id: cs.id, op: 'upsert' });
      expect(rows[0].content_hash).toMatch(/^[0-9a-f]{64}$/);
      const createHash = rows[0].content_hash;

      await s.codingSystems.update(cs.id, { systemCode: 'IGNORED', systemName: 'renamed', url: 'http://x2.org', active: false, publisherId: null });
      rows = await logRows(db, 'coding_system');
      expect(rows).toHaveLength(2);
      expect(rows[1]).toMatchObject({ entity_id: cs.id, op: 'upsert' });
      expect(rows[1].content_hash).not.toBe(createHash); // content changed → new hash

      await s.codingSystems.upsertByUrl({ url: 'http://loinc.org', systemCode: 'LOINC', systemName: 'LOINC v1', publisherId: 'pub-loinc' });
      rows = await logRows(db, 'coding_system');
      expect(rows).toHaveLength(3);
      expect(rows[2]).toMatchObject({ op: 'upsert' });
      expect(rows[2].entity_id).toMatch(/^cs-/);

      await s.codingSystems.delete(cs.id);
      rows = await logRows(db, 'coding_system');
      expect(rows).toHaveLength(4);
      expect(rows[3]).toMatchObject({ entity_id: cs.id, op: 'delete', content_hash: null });
    });

    it('captures term-mapping create/update (upsert) and delete', async () => {
      const { db, s } = await capturingStore();
      const res = await s.termMappings.create({ fromSystem: 'http://x', fromCode: 'AMP', toSystem: 'http://y', toCode: 'Z', toDisplay: 'Zed', mapType: 'SAME-AS', relationship: null, owner: null, isActive: true });
      let rows = await logRows(db, 'term_mapping');
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ entity_id: res.mapping.id, op: 'upsert' });
      expect(rows[0].content_hash).toMatch(/^[0-9a-f]{64}$/);
      const createHash = rows[0].content_hash;

      await s.termMappings.update(res.mapping.id, { fromSystem: 'http://x', fromCode: 'AMP', toSystem: 'http://y', toCode: 'Z2', toDisplay: 'Z2', mapType: 'NARROWER-THAN', relationship: null, owner: null, isActive: true });
      rows = await logRows(db, 'term_mapping');
      expect(rows).toHaveLength(2);
      expect(rows[1]).toMatchObject({ entity_id: res.mapping.id, op: 'upsert' });
      expect(rows[1].content_hash).not.toBe(createHash); // content changed → new hash

      await s.termMappings.delete(res.mapping.id);
      rows = await logRows(db, 'term_mapping');
      expect(rows).toHaveLength(3);
      expect(rows[2]).toMatchObject({ entity_id: res.mapping.id, op: 'delete', content_hash: null });
    });

    // facilities-phase-0 Task 11: the supersede is a real edit to a real row, so it has to reach
    // `reference_change_log` like any other — a deactivation that syncs nowhere would leave a
    // central node still resolving through the mapping this node just retired.
    it('captures BOTH the superseded row and the new one on saveExclusive', async () => {
      const { db, s } = await capturingStore();
      const base: TermMappingInput = {
        fromSystem: 'obs', fromCode: 'BALAB', toSystem: 'reg', toCode: 'L-1',
        toDisplay: null, mapType: 'SAME-AS', relationship: null, owner: null, isActive: true,
      };
      const first = await s.termMappings.saveExclusive(base);
      const second = await s.termMappings.saveExclusive({ ...base, toCode: 'L-2' });

      const rows = await logRows(db, 'term_mapping');
      // create(L-1) … then the supersede of L-1 AND the insert of L-2 — three entries, and the
      // superseded row's own id must be among the last two.
      expect(rows).toHaveLength(3);
      expect(rows.slice(1).map((r) => r.entity_id).sort())
        .toEqual([first.mapping.id, second.mapping.id].sort());
      expect(rows.every((r) => r.op === 'upsert')).toBe(true);
    });

    it('captures term-mapping regardless of owner (not gated on ownership)', async () => {
      const { db, s } = await capturingStore();
      const res = await s.termMappings.create({ fromSystem: 'http://x', fromCode: 'AMP', toSystem: 'http://y', toCode: 'Z', toDisplay: 'Zed', mapType: 'SAME-AS', relationship: null, owner: 'some-lab', isActive: true });
      expect(await logRows(db, 'term_mapping')).toHaveLength(1);
      expect((await logRows(db, 'term_mapping'))[0]).toMatchObject({ entity_id: res.mapping.id, op: 'upsert' });
    });

    it('no-capture path: a store built without a capture writes NO reference_change_log rows', async () => {
      const db = await makeMigratedDb();
      const s = createTerminologyAdminStore(db); // no capture
      const p = await s.publishers.create({ name: 'Lab', role: 'local', icon: null });
      await s.publishers.update(p.id, { name: 'Lab2', role: 'local', icon: null });
      await s.codingSystems.create({ systemCode: 'X', systemName: 'X', url: 'http://x.org', active: true, publisherId: null });
      const res = await s.termMappings.create({ fromSystem: 'http://x', fromCode: 'AMP', toSystem: 'http://y', toCode: 'Z', toDisplay: null, mapType: 'SAME-AS', relationship: null, owner: null, isActive: true });
      await s.termMappings.delete(res.mapping.id);
      await s.publishers.delete(p.id);
      expect(await db.selectFrom('reference_change_log').selectAll().execute()).toHaveLength(0);
    });
  });

  // A facility's permanent id is sha256(`<register url>|<national code>`) — `idFor`,
  // packages/terminology/src/facility-csv.ts. Destroy or re-spell the register's url and every id
  // hashed from it is orphaned: `resolveFacilityRegisterForImport` (facility-register-sources.ts)
  // then refuses every import against it. These tests pin the three doors that used to allow it.
  describe('facility register protection', () => {
    const REGISTER_URL = 'urn:openldr:cs:facility-register:hfr';

    /** A `coding_systems` row shaped exactly as `createFacilityRegisterSourceStore.create` writes
     *  one — including `seeded: false`, which is why the existing seeded-system refusal in
     *  `delete` never fires for a register. */
    async function seedRegister(db: Kysely<InternalSchema>, url = REGISTER_URL, id = 'cs-freg-hfr'): Promise<string> {
      await db.insertInto('coding_systems').values({
        id, system_code: 'HFR', system_name: 'Health Facility Registry', url,
        system_version: null, description: null, active: true, publisher_id: null,
        seeded: false, kind: FACILITY_REGISTER_KIND,
      } as never).execute();
      return id;
    }

    async function seedFacility(db: Kysely<InternalSchema>, id: string, nationalSystem: string, nationalCode: string): Promise<void> {
      await db.insertInto('facility_registry').values({
        id, name: 'Alpha Hospital',
        facility_system: nationalSystem, facility_code: nationalCode, source: 'import',
      } as never).execute();
    }

    it('refuses to delete a facility register that still has facilities, naming the count', async () => {
      const { db, s } = await store();
      const id = await seedRegister(db);
      await seedFacility(db, 'fac-1', REGISTER_URL, '100');
      await seedFacility(db, 'fac-2', REGISTER_URL, '200');

      await expect(s.codingSystems.delete(id, { cascade: true })).rejects.toMatchObject({ kind: 'conflict' });
      await expect(s.codingSystems.delete(id, { cascade: true })).rejects.toThrow(/2 facilities are filed under it/);
      // The refusal must land BEFORE the first write: pg-mem does not roll back on a thrown error,
      // so a guard placed after the cascade would leave the concepts already deleted.
      expect(await db.selectFrom('coding_systems').selectAll().where('id', '=', id).execute()).toHaveLength(1);
    });

    it('still deletes a facility register that has no facilities filed under it', async () => {
      const { db, s } = await store();
      const id = await seedRegister(db);
      // A facility under a DIFFERENT register must not protect this one.
      await seedFacility(db, 'fac-other', 'urn:openldr:cs:facility-register:other', '100');

      await s.codingSystems.delete(id, { cascade: true });
      expect(await db.selectFrom('coding_systems').selectAll().where('id', '=', id).execute()).toHaveLength(0);
    });

    it('refuses to change a facility register url while facilities are filed under the old one', async () => {
      const { db, s } = await store();
      const id = await seedRegister(db);
      await seedFacility(db, 'fac-1', REGISTER_URL, '100');

      const attempt = (): Promise<unknown> => s.codingSystems.update(id, {
        systemCode: 'HFR', systemName: 'Health Facility Registry',
        url: 'urn:openldr:cs:facility-register:hfr-v2', active: true, publisherId: null,
      });
      await expect(attempt()).rejects.toMatchObject({ kind: 'conflict' });
      // Singular wording — the count is 1 here, so this also pins the message's singular branch.
      await expect(attempt()).rejects.toThrow(/1 facility is filed under "urn:openldr:cs:facility-register:hfr"/);
      const row = await db.selectFrom('coding_systems').select(['url']).where('id', '=', id).executeTakeFirstOrThrow();
      expect(row.url).toBe(REGISTER_URL);
    });

    it('still edits name, version, description and active on a register that HAS facilities', async () => {
      const { db, s } = await store();
      const id = await seedRegister(db);
      await seedFacility(db, 'fac-1', REGISTER_URL, '100');
      // Guard against a trivially-passing "still works" test: the setup above must really put a
      // facility under this register, or the url guard would never be reached at all.
      const filed = await db.selectFrom('facility_registry').selectAll().where('facility_system', '=', REGISTER_URL).execute();
      expect(filed).toHaveLength(1);

      const updated = await s.codingSystems.update(id, {
        systemCode: 'HFR', systemName: 'HFR (renamed)', url: REGISTER_URL,
        systemVersion: '2026-08', description: 'national register', active: false, publisherId: null,
      });
      expect(updated.systemName).toBe('HFR (renamed)');
      expect(updated.systemVersion).toBe('2026-08');
      expect(updated.description).toBe('national register');
      expect(updated.active).toBe(false);
      expect(updated.url).toBe(REGISTER_URL);
    });

    it('still changes the url of a NON-register coding system, even with facilities filed under that url', async () => {
      const { db, s } = await store();
      // `create` writes no `kind`, so this row is not a register — but it carries the very url the
      // facility below is filed under. A guard that dropped the `kind` gate would count 1 here and
      // refuse the url change, so this is not a trivially-passing "still works" test.
      const sys = await s.codingSystems.create({ systemCode: 'X', systemName: 'X', url: REGISTER_URL, active: true, publisherId: null });
      await seedFacility(db, 'fac-1', REGISTER_URL, '100');
      const filed = await db.selectFrom('facility_registry').selectAll().where('facility_system', '=', REGISTER_URL).execute();
      expect(filed).toHaveLength(1);
      const kind = await db.selectFrom('coding_systems').select(['kind']).where('id', '=', sys.id).executeTakeFirstOrThrow();
      expect(kind.kind).not.toBe(FACILITY_REGISTER_KIND);

      const updated = await s.codingSystems.update(sys.id, {
        systemCode: 'X', systemName: 'X', url: 'http://x/v2', active: true, publisherId: null,
      });
      expect(updated.url).toBe('http://x/v2');
    });

    it('deletionImpact reports the facilities filed under a register', async () => {
      const { db, s } = await store();
      const id = await seedRegister(db);
      await seedFacility(db, 'fac-1', REGISTER_URL, '100');
      await seedFacility(db, 'fac-2', REGISTER_URL, '200');
      await seedFacility(db, 'fac-other', 'urn:openldr:cs:facility-register:other', '100');

      expect((await s.codingSystems.deletionImpact(id)).facilityCount).toBe(2);
    });

    it('deletionImpact reports 0 facilities for a coding system that is not a register', async () => {
      const { db, s } = await store();
      // Same url as facilities are filed under, but `kind` is NULL — not a register.
      const sys = await s.codingSystems.create({ systemCode: 'X', systemName: 'X', url: REGISTER_URL, active: true, publisherId: null });
      await seedFacility(db, 'fac-1', REGISTER_URL, '100');

      expect((await s.codingSystems.deletionImpact(sys.id)).facilityCount).toBe(0);
      // …and the delete guard is gated on the same `kind`, so this row stays deletable.
      await s.codingSystems.delete(sys.id, { cascade: true });
      expect(await s.codingSystems.getByUrl(REGISTER_URL)).toBeNull();
    });

    // ── Guarding the delete against a half-removed vocabulary ─────────────────────────────────
    //
    // A live incident: an operator deleted a register's own facility-type system. Its concepts and
    // its value set both survived, so imports kept resolving through it, but the system vanished
    // from terminology and `addRegisterFacilityType` could never put it back, because that function
    // creates the system only when the register's value set is ABSENT. The result was a working
    // vocabulary nobody could see or manage. These guards refuse that delete instead.

    it('refuses to delete a coding system a value set still includes', async () => {
      const { s } = await store();
      const sys = await s.codingSystems.create({
        systemCode: 'LOCAL', systemName: 'Local', url: 'urn:x:local', active: true, publisherId: null,
      });
      await s.valueSets.save({
        url: 'urn:x:vs', name: 'vs', title: null, description: null, category: null,
        compose: { include: [{ system: 'urn:x:local' }] },
      } as never);

      await expect(s.codingSystems.delete(sys.id, { cascade: true }))
        .rejects.toThrow(/value set/i);
      expect(await s.codingSystems.getByUrl('urn:x:local')).not.toBeNull();
    });

    it('refuses to delete a coding system an active mapping still resolves into', async () => {
      const { s } = await store();
      const sys = await s.codingSystems.create({
        systemCode: 'LOCAL', systemName: 'Local', url: 'urn:x:local', active: true, publisherId: null,
      });
      await s.termMappings.create({
        fromSystem: 'urn:x:observed', fromCode: 'Raw Value',
        toSystem: 'urn:x:local', toCode: 'raw-value', toDisplay: 'Raw Value',
        mapType: 'SAME-AS', relationship: null, owner: null, isActive: true,
      });

      await expect(s.codingSystems.delete(sys.id, { cascade: true }))
        .rejects.toThrow(/mapping/i);
      expect(await s.codingSystems.getByUrl('urn:x:local')).not.toBeNull();
    });

    it('allows the delete once the only mapping into it is inactive', async () => {
      const { s } = await store();
      const sys = await s.codingSystems.create({
        systemCode: 'LOCAL', systemName: 'Local', url: 'urn:x:local', active: true, publisherId: null,
      });
      await s.termMappings.create({
        fromSystem: 'urn:x:observed', fromCode: 'Raw Value',
        toSystem: 'urn:x:local', toCode: 'raw-value', toDisplay: 'Raw Value',
        mapType: 'SAME-AS', relationship: null, owner: null, isActive: false,
      });

      await s.codingSystems.delete(sys.id, { cascade: true });
      expect(await s.codingSystems.getByUrl('urn:x:local')).toBeNull();
    });

    it('deletionImpact reports what would block the delete', async () => {
      const { s } = await store();
      const sys = await s.codingSystems.create({
        systemCode: 'LOCAL', systemName: 'Local', url: 'urn:x:local', active: true, publisherId: null,
      });
      await s.valueSets.save({
        url: 'urn:x:vs', name: 'vs', title: null, description: null, category: null,
        compose: { include: [{ system: 'urn:x:local' }] },
      } as never);
      await s.termMappings.create({
        fromSystem: 'urn:x:observed', fromCode: 'Raw Value',
        toSystem: 'urn:x:local', toCode: 'raw-value', toDisplay: 'Raw Value',
        mapType: 'SAME-AS', relationship: null, owner: null, isActive: true,
      });

      const impact = await s.codingSystems.deletionImpact(sys.id);
      expect(impact.valueSetsIncludingIt).toEqual(['urn:x:vs']);
      expect(impact.activeMappingsIntoIt).toBe(1);
    });

    // Evidence for leaving `term_mappings` out of `mappingCount`: the store is the ONLY writer of
    // `term_mappings` (grep: two `insertInto('term_mappings')` sites, both here), and both mirror
    // the row into `concept_map_elements`. A mapping naming the register url is therefore already
    // one `mappingCount`; counting `term_mappings` on top would count it twice.
    it('a mapping naming the register url is already one mappingCount, not zero', async () => {
      const { db, s } = await store();
      const id = await seedRegister(db);
      await s.termMappings.create({
        fromSystem: 'urn:openldr:cs:facility-observed', fromCode: 'ALPHA HOSP',
        toSystem: REGISTER_URL, toCode: '100', toDisplay: 'Alpha Hospital',
        mapType: 'SAME-AS', relationship: null, owner: null, isActive: true,
      });
      const mirrored = await db.selectFrom('concept_map_elements').selectAll().where('target_system', '=', REGISTER_URL).execute();
      expect(mirrored).toHaveLength(1);
      expect((await s.codingSystems.deletionImpact(id)).mappingCount).toBe(1);
    });
  });
});

describe('term mappings inside a caller transaction (test catalog S3)', () => {
  const input = (toCode: string, isActive = true): TermMappingInput => ({
    fromSystem: 'urn:openldr:codesystem:test-catalog', fromCode: 'HIVVL',
    toSystem: 'http://loinc.org', toCode, toDisplay: null, mapType: 'SAME-AS', isActive,
  });

  it('saveExclusive writes on the given transaction and opens none of its own', async () => {
    const db = await makeMigratedDb();
    const admin = createTerminologyAdminStore(db);
    const opened = vi.spyOn(db, 'transaction');
    let result: Awaited<ReturnType<typeof admin.termMappings.saveExclusive>> | undefined;
    await db.transaction().execute(async (trx) => {
      opened.mockClear(); // the outer transaction above is the caller's own
      result = await admin.termMappings.saveExclusive(input('25836-8'), { trx });
      expect(opened).not.toHaveBeenCalled();
    });
    expect(result?.mapping).toMatchObject({ fromCode: 'HIVVL', toCode: '25836-8', isActive: true });
    expect(await db.selectFrom('concept_map_elements').select('target_code').where('source_code', '=', 'HIVVL').execute())
      .toEqual([{ target_code: '25836-8' }]);
  });

  it('update writes on the given transaction, opens none, and drops the mirror of a deactivated link', async () => {
    const db = await makeMigratedDb();
    const admin = createTerminologyAdminStore(db);
    const { mapping } = await admin.termMappings.saveExclusive(input('25836-8'));
    const opened = vi.spyOn(db, 'transaction');
    await db.transaction().execute(async (trx) => {
      opened.mockClear();
      const { id, ...rest } = mapping;
      await admin.termMappings.update(id, { ...rest, isActive: false }, { trx });
      expect(opened).not.toHaveBeenCalled();
    });
    expect(await db.selectFrom('term_mappings').select('is_active').where('id', '=', mapping.id).executeTakeFirstOrThrow())
      .toEqual({ is_active: false });
    expect(await db.selectFrom('concept_map_elements').select('target_code').where('source_code', '=', 'HIVVL').execute())
      .toEqual([]);
  });

  it('still opens its own transaction when no caller transaction is given', async () => {
    const db = await makeMigratedDb();
    const admin = createTerminologyAdminStore(db);
    const opened = vi.spyOn(db, 'transaction');
    await admin.termMappings.saveExclusive(input('25836-8'));
    expect(opened).toHaveBeenCalledTimes(1);
  });
});
