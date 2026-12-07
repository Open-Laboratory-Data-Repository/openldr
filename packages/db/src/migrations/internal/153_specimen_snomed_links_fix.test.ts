import { describe, it, expect } from 'vitest';
import type { Kysely } from 'kysely';
import { makeMigratedDb, makeMigratedDbUpTo } from './test-helpers';
import { createFhirStore } from '../../fhir-store';
import { createTerminologyStore } from '../../terminology-store';
import { up, down } from './153_specimen_snomed_links_fix';

const LOCAL = 'urn:openldr:cs:local';
const SNOMED = 'http://snomed.info/sct';
const LOCAL_MAP = 'urn:openldr:terminology:local-map';
const FIXED: Array<[string, string, string]> = [
  ['SPT', '119394009', '119334006'],
  ['CSF', '258566005', '258450006'],
  ['SYN', '258580003', '119332005'],
  ['WND', '119295008', '119365002'],
  ['NASL', '258603007', '445297001'],
];

async function snomedLinks(db: Kysely<any>, code: string) {
  const mappings = await db.selectFrom('term_mappings').select(['id', 'to_code', 'is_active'])
    .where('from_system', '=', LOCAL).where('from_code', '=', code).where('to_system', '=', SNOMED).orderBy('id').execute();
  const elements = await db.selectFrom('concept_map_elements').select(['target_code'])
    .where('map_url', '=', LOCAL_MAP).where('source_system', '=', LOCAL).where('source_code', '=', code).where('target_system', '=', SNOMED)
    .orderBy('target_code').execute();
  return { mappings, elements: elements.map((e) => e.target_code as string) };
}

async function translate(db: Kysely<any>, code: string): Promise<string[]> {
  const store = createTerminologyStore(db, createFhirStore(db));
  return (await store.translate({ mapUrl: LOCAL_MAP, system: LOCAL, code, targetSystem: SNOMED })).map((h) => h.targetCode);
}

describe('153_specimen_snomed_links_fix', () => {
  it('after every migration, each of the five types translates to its right SNOMED code only', async () => {
    const db = await makeMigratedDb();
    for (const [code, , right] of FIXED) {
      expect(await translate(db, code)).toEqual([right]);
      expect(await snomedLinks(db, code)).toEqual({ mappings: [{ id: `tm-m143-${code}`, to_code: right, is_active: true }], elements: [right] });
    }
    // The links 143 got right, and 144's, are untouched.
    expect(await translate(db, 'BLD')).toEqual(['119297000']);
    expect(await translate(db, 'BM')).toEqual(['119359002']);
    expect(await translate(db, 'SERPL')).toEqual(['122592007']);
  });

  it('changes nothing when it runs twice', async () => {
    const db = await makeMigratedDb();
    await up(db);
    for (const [code, , right] of FIXED) expect(await snomedLinks(db, code)).toEqual({ mappings: [{ id: `tm-m143-${code}`, to_code: right, is_active: true }], elements: [right] });
  });

  it('leaves a link the lab edited or switched off as it is', async () => {
    const db = await makeMigratedDbUpTo('152_report_schedule_hour');
    await db.updateTable('term_mappings').set({ to_display: 'Kept by the lab' }).where('id', '=', 'tm-m143-SPT').execute();
    await db.updateTable('term_mappings').set({ is_active: false }).where('id', '=', 'tm-m143-CSF').execute();
    await up(db);
    expect(await snomedLinks(db, 'SPT')).toEqual({ mappings: [{ id: 'tm-m143-SPT', to_code: '119394009', is_active: true }], elements: ['119394009'] });
    expect((await snomedLinks(db, 'CSF')).mappings).toEqual([{ id: 'tm-m143-CSF', to_code: '258566005', is_active: false }]);
    // The others still move.
    expect(await translate(db, 'SYN')).toEqual(['119332005']);
  });

  it('keeps the old mirror while a link the lab made itself still points there', async () => {
    const db = await makeMigratedDbUpTo('152_report_schedule_hour');
    await db.insertInto('term_mappings').values({
      id: 'tm-lab-spt', from_system: LOCAL, from_code: 'SPT', to_system: SNOMED, to_code: '119394009',
      to_display: null, map_type: 'SAME-AS', relationship: null, owner: null, is_active: true,
    }).execute();
    await up(db);
    expect(await snomedLinks(db, 'SPT')).toEqual({
      mappings: [{ id: 'tm-lab-spt', to_code: '119394009', is_active: true }, { id: 'tm-m143-SPT', to_code: '119334006', is_active: true }],
      elements: ['119334006', '119394009'],
    });
  });

  it('down puts back only the links it moved and nobody changed since', async () => {
    const db = await makeMigratedDb();
    await db.updateTable('term_mappings').set({ to_display: 'Kept' }).where('id', '=', 'tm-m143-WND').execute();
    await down(db);
    expect(await translate(db, 'SPT')).toEqual(['119394009']);
    expect(await translate(db, 'NASL')).toEqual(['258603007']);
    expect((await snomedLinks(db, 'WND')).mappings).toEqual([{ id: 'tm-m143-WND', to_code: '119365002', is_active: true }]);
  });
});
