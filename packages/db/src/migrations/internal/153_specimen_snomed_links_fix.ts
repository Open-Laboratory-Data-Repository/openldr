import { type Kysely, sql } from 'kysely';

// Fixes five wrong SNOMED links from 143, as 144 fixed Bone marrow. Checked on 2026-12-07 against the
// operator's loaded SNOMED CT (international, June 2026). 143 linked:
//   SPT  Sputum          119394009  Specimen from vagina            -> 119334006  Sputum specimen
//   CSF  CSF             258566005  Deoxyribonucleic acid specimen  -> 258450006  Cerebrospinal fluid specimen
//   SYN  Synovial fluid  258580003  Whole blood specimen            -> 119332005  Synovial fluid specimen
//   WND  Wound specimen  119295008  Specimen obtained by aspiration -> 119365002  Specimen from wound
//   NASL Nasal swab      258603007  Specimen from respiratory system -> 445297001 Swab of internal nose
// So a LOINC pick for a vaginal test suggested Sputum, and one for a sputum test found nothing (F14,
// 0.1.19 rerun). CSF takes 258450006, the one of SNOMED's two active CSF specimen codes that LOINC
// links its tests to. Nasal swab takes the concept that means a nasal swab, not LOINC's broader
// "Specimen from nose"; the operator chose this on 2026-12-07.
//
// A link moves only while it is still the row 143 wrote: its id, still pointing at the wrong code,
// still active and otherwise unchanged. Its concept_map_elements mirror moves with it. A link a person
// made or changed is left alone. Like 143 and 144, this writes no fhir.change_log row.
// Values are inlined, not imported: a migration is a frozen record of one release (see 078).
const LOCAL_CS = 'urn:openldr:cs:local';
const SNOMED = 'http://snomed.info/sct';
const LOCAL_MAP_URL = 'urn:openldr:terminology:local-map';

const RELINKS: Array<{ code: string; wrong: string; right: string }> = [
  { code: 'SPT', wrong: '119394009', right: '119334006' },
  { code: 'CSF', wrong: '258566005', right: '258450006' },
  { code: 'SYN', wrong: '258580003', right: '119332005' },
  { code: 'WND', wrong: '119295008', right: '119365002' },
  { code: 'NASL', wrong: '258603007', right: '445297001' },
];
/** The id 143 gave each link. */
const idOf = (code: string) => `tm-m143-${code}`;

/** True when the row still says what `toCode` and the rest of a seeded SAME-AS link say. */
function isSeededLink(row: Record<string, unknown> | undefined, code: string, toCode: string): boolean {
  return !!row && row.from_system === LOCAL_CS && row.from_code === code && row.to_system === SNOMED
    && row.to_code === toCode && row.map_type === 'SAME-AS' && row.is_active === true
    && row.to_display === null && row.relationship === null && row.owner === null;
}

/** Point the mirror of `code`'s link at `to` instead of `from`. The old mirror stays while another
 *  active row still makes that link. */
async function moveMirror(db: Kysely<any>, code: string, from: string, to: string): Promise<void> {
  const other = await db.selectFrom('term_mappings').select('id')
    .where('from_system', '=', LOCAL_CS).where('from_code', '=', code)
    .where('to_system', '=', SNOMED).where('to_code', '=', from).where('is_active', '=', true).executeTakeFirst();
  if (!other) {
    await db.deleteFrom('concept_map_elements')
      .where('map_url', '=', LOCAL_MAP_URL).where('source_system', '=', LOCAL_CS).where('source_code', '=', code)
      .where('target_system', '=', SNOMED).where('target_code', '=', from).execute();
  }
  await db.deleteFrom('concept_map_elements')
    .where('map_url', '=', LOCAL_MAP_URL).where('source_system', '=', LOCAL_CS).where('source_code', '=', code)
    .where('target_system', '=', SNOMED).where('target_code', '=', to).execute();
  await db.insertInto('concept_map_elements').values({
    map_url: LOCAL_MAP_URL, source_system: LOCAL_CS, source_code: code,
    target_system: SNOMED, target_code: to, equivalence: 'SAME-AS',
  }).execute();
}

async function relink(db: Kysely<any>, code: string, from: string, to: string): Promise<void> {
  const row = await db.selectFrom('term_mappings').selectAll().where('id', '=', idOf(code)).executeTakeFirst();
  if (!isSeededLink(row, code, from)) return;
  await db.updateTable('term_mappings').set({ to_code: to, updated_at: sql`now()` }).where('id', '=', idOf(code)).execute();
  await moveMirror(db, code, from, to);
}

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const r of RELINKS) await relink(db as Kysely<any>, r.code, r.wrong, r.right);
}

// down puts back only a link this migration moved and nobody changed since.
export async function down(db: Kysely<unknown>): Promise<void> {
  for (const r of RELINKS) await relink(db as Kysely<any>, r.code, r.right, r.wrong);
}
