import { sql, type Kysely } from 'kysely';
import type { ExternalSchema, TargetEngine } from '@openldr/db';
import { ageInYears, birthYear, createRefCodec, maskName, maskValue } from './patient-mask';
import { PatientIndexError, type PatientIdentifierSystems } from './patient-identifier-systems';

// The patient index reads (docs/superpowers/specs/2026-10-12-patient-index-design.md, sections 2-4).
// Read-only: the HIMS owns the records. Every response is built here, masked unless the caller holds
// patients.view_identifiers, and carries an opaque ref instead of the resource id.
//
// pg-mem has no correlated subqueries (AGENTS.md section 7), so per-row facts (identifiers, request
// stats, facility names) are separate queries over the page's ids, joined in code.

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 200;
const STATUSES = ['active', 'merged', 'all'] as const;
// MSSQL allows about 2,100 parameters per statement, so every IN list is cut into parts this long.
const CHUNK = 500;

function chunks<T>(xs: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
}

export type PatientStatus = typeof STATUSES[number];
export interface PatientListQuery { q: string; status: PatientStatus; limit: number; offset: number }
/** A strong-match lookup (patients.find, plan 2026-11-23-plugin-host-2b ruling 5): one exact
 *  identifier, or given and family name with a full birth date. Never a prefix or a part. */
export type PatientFindMatch =
  | { kind: 'identifier'; system: string | null; value: string }
  | { kind: 'name'; given: string; family: string; birthDate: string };
export interface PatientFindQuery { match: PatientFindMatch; status: PatientStatus; limit: number; offset: number }
export interface PatientIdentifierView { system: string | null; label: string | null; value: string }
export interface PatientRow {
  ref: string; id: string | null; name: string | null; sex: string | null; birthDate: string | null;
  ageYears: number | null; identifiers: PatientIdentifierView[];
  managingFacility: { reference: string; name: string | null } | null;
  active: boolean; replacedByRef: string | null; lastRequestAt: string | null; requestCount: number;
}
export interface PatientList { rows: PatientRow[]; total: number; masked: boolean }
export interface PatientDetail extends PatientRow { patientGuid: string | null; phone: string | null; email: string | null; masked: boolean }
export interface PatientRequestRow { authoredAt: string | null; panel: string | null; requester: string | null; status: string | null; resultCount: number }
export interface PatientRequestList { rows: PatientRequestRow[]; total: number }

export interface PatientIndex {
  /** `facilities`, when given, keeps only patients whose managing organization is one of these
   *  facility ids (compared without case). An empty list matches no one. A plugin's caller with a
   *  data limit passes it (plugin-host.ts); the studio route passes none. */
  list(q: PatientListQuery, opts: { unmask: boolean; facilities?: string[] }): Promise<PatientList>;
  /** A strong-match lookup only: never a partial name or identifier. `facilities` as in `list`. */
  find(q: PatientFindQuery, opts: { unmask: boolean; facilities?: string[] }): Promise<PatientList>;
  get(ref: string, opts: { unmask: boolean }): Promise<PatientDetail>;
  getById(id: string, opts: { unmask: boolean }): Promise<PatientDetail>;
  idForRef(ref: string): string | null;
  requests(ref: string, q: { limit: number; offset: number }): Promise<PatientRequestList>;
  requestsById(id: string, q: { limit: number; offset: number }): Promise<PatientRequestList>;
  /** Patient rows for these ids, masked unless `unmask`, in the given order. Missing ids are skipped.
   *  The duplicates list builds its members here so masking stays in this file. */
  rowsByIds(ids: string[], opts: { unmask: boolean }): Promise<PatientRow[]>;
}

/** The patient a merged record was merged into: its ref, its id (null when masked) and its name,
 *  masked as the record itself is. */
export interface PatientReplacement { ref: string; id: string | null; name: string | null }

/**
 * The patient that replaced a merged record, for the detail views (the studio route and the CLI).
 * Null when the record was not merged, or the replacement is no longer there. Not part of
 * `getById`: a plugin with a data limit reads `getById`, and must not learn the name of a patient
 * outside its limit.
 */
export async function replacementOf(
  index: Pick<PatientIndex, 'idForRef' | 'rowsByIds'>,
  detail: { replacedByRef: string | null },
  opts: { unmask: boolean },
): Promise<PatientReplacement | null> {
  if (!detail.replacedByRef) return null;
  const id = index.idForRef(detail.replacedByRef);
  if (id === null) return null;
  const [row] = await index.rowsByIds([id], { unmask: opts.unmask });
  return row ? { ref: row.ref, id: row.id, name: row.name } : null;
}

export function parsePageQuery(raw: Record<string, unknown>): { ok: true; query: { limit: number; offset: number } } | { ok: false; error: string } {
  const limitRaw = raw.limit === undefined || raw.limit === '' ? String(DEFAULT_LIMIT) : String(raw.limit);
  const limit = Number(limitRaw);
  if (!/^\d+$/.test(limitRaw) || limit < 1 || limit > MAX_LIMIT) return { ok: false, error: `limit must be a whole number from 1 to ${MAX_LIMIT}` };
  const offsetRaw = raw.offset === undefined || raw.offset === '' ? '0' : String(raw.offset);
  if (!/^\d+$/.test(offsetRaw)) return { ok: false, error: 'offset must be a whole number from 0' };
  return { ok: true, query: { limit, offset: Number(offsetRaw) } };
}

export function parsePatientListQuery(raw: Record<string, unknown>): { ok: true; query: PatientListQuery } | { ok: false; error: string } {
  const status = raw.status === undefined || raw.status === '' ? 'active' : String(raw.status);
  if (!(STATUSES as readonly string[]).includes(status)) return { ok: false, error: 'status must be active, merged or all' };
  const page = parsePageQuery(raw);
  if (!page.ok) return page;
  const q = typeof raw.search === 'string' ? raw.search.trim() : '';
  return { ok: true, query: { q, status: status as PatientStatus, ...page.query } };
}

const FULL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar date written YYYY-MM-DD. A year alone or a year and month is not one. */
export function isFullBirthDate(s: string): boolean {
  const m = FULL_DATE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** Checks a strong-match lookup: exactly one exact identifier, or given, family and a full birth
 *  date together. */
export function parsePatientFindQuery(raw: {
  identifier?: { system?: string; value: string }; given?: string; family?: string; birthDate?: string;
  status?: string; limit?: number; offset?: number;
}): { ok: true; query: PatientFindQuery } | { ok: false; error: string } {
  const status = raw.status === undefined || raw.status === '' ? 'active' : raw.status;
  if (!(STATUSES as readonly string[]).includes(status)) return { ok: false, error: 'status must be active, merged or all' };
  const page = parsePageQuery({ limit: raw.limit, offset: raw.offset });
  if (!page.ok) return page;
  const named = raw.given !== undefined || raw.family !== undefined || raw.birthDate !== undefined;
  if (raw.identifier && named) return { ok: false, error: 'give an identifier, or a name with birth date, not both' };
  let match: PatientFindMatch;
  if (raw.identifier) {
    const value = raw.identifier.value.trim();
    if (!value) return { ok: false, error: 'the identifier value is empty' };
    const system = raw.identifier.system?.trim() || null;
    match = { kind: 'identifier', system, value };
  } else if (named) {
    const given = raw.given?.trim() ?? '';
    const family = raw.family?.trim() ?? '';
    const birthDate = raw.birthDate?.trim() ?? '';
    if (!given || !family || !birthDate) return { ok: false, error: 'a name search needs given, family and birthDate together' };
    if (!isFullBirthDate(birthDate)) return { ok: false, error: 'birthDate must be a full date, YYYY-MM-DD' };
    match = { kind: 'name', given, family, birthDate };
  } else {
    return { ok: false, error: 'give an exact identifier, or given, family and birthDate' };
  }
  return { ok: true, query: { match, status: status as PatientStatus, ...page.query } };
}

type PatientRecord = {
  id: string; patient_guid: string | null; surname: string | null; firstname: string | null;
  date_of_birth: string | null; sex: string | null; phone: string | null; email: string | null;
  managing_organization: string | null; active: boolean; replaced_by_id: string | null;
};

const PATIENT_COLUMNS = ['id', 'patient_guid', 'surname', 'firstname', 'date_of_birth', 'sex', 'phone', 'email',
  'managing_organization', 'active', 'replaced_by_id'] as const;

const fullName = (r: { firstname: string | null; surname: string | null }) =>
  [r.firstname, r.surname].filter((s) => s && s.trim()).join(' ') || null;
const maskedName = (r: { firstname: string | null; surname: string | null }) =>
  [maskName(r.firstname), maskName(r.surname)].filter(Boolean).join(' ') || null;

/** The masked list's sort key: an MD5 hash of the patient id. A patient id can carry PID-3
 *  (`Patient/hl7-{id}`), so ordering by id would line rows up in the order of the full identifier
 *  beside their last four characters. The hash is stable, so paging holds, and says nothing about
 *  the id's value. Each dialect names the function differently. */
export function neutralOrder(engine: TargetEngine) {
  return engine === 'mssql'
    ? sql`convert(varchar(32), hashbytes('MD5', ${sql.ref('id')}), 2)`
    : sql`md5(${sql.ref('id')})`;
}

export function createPatientIndex(deps: {
  externalDb: Kysely<ExternalSchema>; systems: PatientIdentifierSystems; engine: TargetEngine;
  now?: () => Date; refKey?: Buffer;
  /** Names from the facility register (internal database) for ids the warehouse `facilities`
   *  table lacks. A facility made in Studio or by an import lives there; it reaches the warehouse
   *  only through ingest, so a plugin's patient can name one the warehouse has never seen. */
  registerFacilityNames?: (ids: string[]) => Promise<Map<string, string>>;
}): PatientIndex {
  const { externalDb: db, systems } = deps;
  const now = deps.now ?? (() => new Date());
  const refs = createRefCodec(deps.refKey);

  /** Patient ids whose searchable identifier, or patient_guid, equals q exactly. */
  async function exactMatches(q: string): Promise<string[]> {
    const unsearchable = await systems.unsearchableSystems();
    let byIdentifier = db.selectFrom('patient_identifiers').select('patient_id').where('value', '=', q);
    if (unsearchable.length) {
      byIdentifier = byIdentifier.where((eb) => eb.or([eb('system', 'is', null), eb('system', 'not in', unsearchable)]));
    }
    const [a, b] = await Promise.all([
      byIdentifier.execute(),
      db.selectFrom('patients').select('id').where('patient_guid', '=', q).execute(),
    ]);
    return [...new Set([...a.map((r) => r.patient_id), ...b.map((r) => r.id)])];
  }

  async function identifiersFor(ids: string[]) {
    const out = new Map<string, { system: string | null; value: string }[]>();
    // One patient's identifiers all fall in one chunk, so the per-patient order holds.
    for (const part of chunks(ids)) {
      const rows = await db.selectFrom('patient_identifiers').select(['patient_id', 'system', 'value'])
        .where('patient_id', 'in', part).orderBy('system').orderBy('value').execute();
      for (const r of rows) out.set(r.patient_id, [...(out.get(r.patient_id) ?? []), { system: r.system, value: r.value }]);
    }
    return out;
  }

  async function requestStatsFor(ids: string[]) {
    const out = new Map<string, { n: number; last: string | null }>();
    for (const part of chunks(ids)) {
      const rows = await db.selectFrom('lab_requests')
        .select(['patient_id', (eb) => eb.fn.countAll<string | number>().as('n'), (eb) => eb.fn.max('authored_at').as('last')])
        .where('patient_id', 'in', part).groupBy('patient_id').execute();
      for (const r of rows) out.set(String(r.patient_id), { n: Number(r.n), last: (r.last as string | null) ?? null });
    }
    return out;
  }

  async function facilityNamesFor(refsIn: (string | null)[]) {
    const ids = [...new Set(refsIn.filter((r): r is string => !!r).map((r) => r.replace(/^Organization\//, '')))];
    const out = new Map<string, string | null>();
    for (const part of chunks(ids)) {
      const rows = await db.selectFrom('facilities').select(['id', 'facility_name']).where('id', 'in', part).execute();
      for (const r of rows) out.set(r.id, r.facility_name);
    }
    const missing = ids.filter((id) => !out.get(id));
    if (missing.length > 0 && deps.registerFacilityNames) {
      const named = await deps.registerFacilityNames(missing).catch(() => new Map<string, string>());
      for (const [id, name] of named) out.set(id, name);
    }
    return out;
  }

  async function build(records: PatientRecord[], unmask: boolean, allIdentifiers: boolean): Promise<Array<PatientRow & { record: PatientRecord }>> {
    const ids = records.map((r) => r.id);
    const [idents, stats, facilities] = await Promise.all([
      identifiersFor(ids), requestStatsFor(ids), facilityNamesFor(records.map((r) => r.managing_organization)),
    ]);
    const pageSystems = [...new Set([...idents.values()].flat().map((i) => i.system).filter((x): x is string => x !== null))];
    const settings = await systems.settingsFor(pageSystems);
    const today = now();
    return records.map((r) => {
      const identifiers = (idents.get(r.id) ?? [])
        .filter((i) => allIdentifiers || (i.system !== null && settings.get(i.system)?.listColumn === true))
        .map((i) => ({
          system: i.system,
          label: i.system === null ? null : settings.get(i.system)?.label ?? null,
          value: unmask ? i.value : (maskValue(i.value) as string),
        }));
      const org = r.managing_organization;
      const s = stats.get(r.id);
      return {
        record: r,
        ref: refs.encode(r.id),
        id: unmask ? r.id : null,
        name: unmask ? fullName(r) : maskedName(r),
        sex: r.sex,
        birthDate: unmask ? r.date_of_birth : birthYear(r.date_of_birth),
        ageYears: ageInYears(r.date_of_birth, today),
        identifiers,
        managingFacility: org ? { reference: org, name: facilities.get(org.replace(/^Organization\//, '')) ?? null } : null,
        active: Boolean(r.active),
        replacedByRef: r.replaced_by_id ? refs.encode(r.replaced_by_id) : null,
        lastRequestAt: s?.last ?? null,
        requestCount: s?.n ?? 0,
      };
    });
  }

  /** The patients table cut to the caller's facilities and the status. Null when the facility list
   *  is empty, which matches no one. */
  function scoped(status: PatientStatus, facilities: string[] | undefined) {
    let base = db.selectFrom('patients');
    if (facilities) {
      if (facilities.length === 0) return null;
      const orgs = [...new Set(facilities.map((f) => `organization/${f.toLowerCase()}`))];
      base = base.where(sql<boolean>`lower(${sql.ref('managing_organization')}) in (${sql.join(orgs)})`);
    }
    if (status === 'active') base = base.where('active', '=', true).where('replaced_by_id', 'is', null);
    if (status === 'merged') base = base.where((eb) => eb.or([eb('active', '=', false), eb('replaced_by_id', 'is not', null)]));
    return base;
  }

  async function find(q: PatientFindQuery, opts: { unmask: boolean; facilities?: string[] }): Promise<PatientList> {
    let base = scoped(q.status, opts.facilities);
    if (!base) return { rows: [], total: 0, masked: !opts.unmask };
    const m = q.match;
    if (m.kind === 'identifier') {
      // Equality only. A system marked not searchable is skipped, as in the list's exact match.
      const unsearchable = await systems.unsearchableSystems();
      if (m.system !== null && unsearchable.includes(m.system)) return { rows: [], total: 0, masked: !opts.unmask };
      let byIdentifier = db.selectFrom('patient_identifiers').select('patient_id').where('value', '=', m.value);
      if (m.system !== null) byIdentifier = byIdentifier.where('system', '=', m.system);
      else if (unsearchable.length) {
        byIdentifier = byIdentifier.where((eb) => eb.or([eb('system', 'is', null), eb('system', 'not in', unsearchable)]));
      }
      const ids = new Set((await byIdentifier.execute()).map((r) => r.patient_id));
      // patient_guid has no system, so only a search without one matches it.
      if (m.system === null) {
        for (const r of await db.selectFrom('patients').select('id').where('patient_guid', '=', m.value).execute()) ids.add(r.id);
      }
      if (!ids.size) return { rows: [], total: 0, masked: !opts.unmask };
      base = base.where('id', 'in', [...ids]);
    } else {
      // Whole given and family name, without case, and the full birth date. A stored date may carry
      // a time after the day.
      base = base
        .where(sql<boolean>`lower(${sql.ref('firstname')}) = ${m.given.toLowerCase()}`)
        .where(sql<boolean>`lower(${sql.ref('surname')}) = ${m.family.toLowerCase()}`)
        .where((eb) => eb.or([eb('date_of_birth', '=', m.birthDate), eb('date_of_birth', 'like', `${m.birthDate}T%`)]));
    }
    return page(base, q, opts.unmask);
  }

  async function page(base: NonNullable<ReturnType<typeof scoped>>, q: { limit: number; offset: number }, unmask: boolean): Promise<PatientList> {
    // A masked list sorts by a hash of the id (neutralOrder), so the order hints at neither the name
    // nor the identifier. The unique id ends both orders.
    let ordered = base.select([...PATIENT_COLUMNS]);
    ordered = unmask
      ? ordered.orderBy('surname').orderBy('firstname').orderBy('id')
      : ordered.orderBy(neutralOrder(deps.engine)).orderBy('id');
    const [records, counted] = await Promise.all([
      ordered.limit(q.limit).offset(q.offset).execute(),
      base.select((eb) => eb.fn.countAll<string | number>().as('n')).executeTakeFirst(),
    ]);
    const rows = (await build(records as PatientRecord[], unmask, false)).map(({ record: _r, ...row }) => row);
    return { rows, total: Number(counted?.n ?? 0), masked: !unmask };
  }

  async function list(q: PatientListQuery, opts: { unmask: boolean; facilities?: string[] }): Promise<PatientList> {
    let base = scoped(q.status, opts.facilities);
    if (!base) return { rows: [], total: 0, masked: !opts.unmask };
    if (q.q) {
      const exact = await exactMatches(q.q);
      if (opts.unmask) {
        // lower(col) LIKE lower(?) holds on Postgres, MySQL and MSSQL, as reference-search.ts notes.
        // A name is two columns (firstname, surname), so "Docs Example" matches no single column as one
        // phrase. Split on spaces: every word has to appear in at least one column. A one-word search
        // is the same as before, and a phrase that sits inside one column still matches.
        const words = q.q.toLowerCase().split(/\s+/).filter(Boolean);
        const columns = ['surname', 'firstname', 'patient_guid'] as const;
        base = base.where((eb) => eb.or([
          eb.and(words.map((word) => {
            const needle = `%${word}%`;
            return eb.or(columns.map((c) => sql<boolean>`lower(${sql.ref(c)}) like ${needle}`));
          })),
          ...(exact.length ? [eb('id', 'in', exact)] : []),
        ]));
      } else {
        if (!exact.length) return { rows: [], total: 0, masked: true };
        base = base.where('id', 'in', exact);
      }
    }
    return page(base, q, opts.unmask);
  }

  async function getById(id: string, opts: { unmask: boolean }): Promise<PatientDetail> {
    const record = await db.selectFrom('patients').select([...PATIENT_COLUMNS]).where('id', '=', id).executeTakeFirst();
    if (!record) throw new PatientIndexError('patient not found', 'not-found');
    const [{ record: r, ...row }] = await build([record as PatientRecord], opts.unmask, true);
    return {
      ...row,
      patientGuid: opts.unmask ? r.patient_guid : maskValue(r.patient_guid),
      phone: opts.unmask ? r.phone : null,
      email: opts.unmask ? r.email : null,
      masked: !opts.unmask,
    };
  }

  function idForRef(ref: string): string | null {
    return refs.decode(ref);
  }

  function requireId(ref: string): string {
    const id = refs.decode(ref);
    if (!id) throw new PatientIndexError('patient not found', 'not-found');
    return id;
  }

  async function requestsById(id: string, q: { limit: number; offset: number }): Promise<PatientRequestList> {
    const base = db.selectFrom('lab_requests').where('patient_id', '=', id);
    // Nulls last on every dialect: Postgres sorts nulls first in a descending order. id breaks ties.
    const [rows, counted] = await Promise.all([
      base.select(['id', 'authored_at', 'panel_code', 'panel_desc', 'requester_display', 'requester_code', 'status'])
        .orderBy(sql`case when authored_at is null then 1 else 0 end`).orderBy('authored_at', 'desc').orderBy('id')
        .limit(q.limit).offset(q.offset).execute(),
      base.select((eb) => eb.fn.countAll<string | number>().as('n')).executeTakeFirst(),
    ]);
    const ids = rows.map((r) => r.id);
    // A cancelled result is a rejected test with no value (024_lab_result_status), so it is not counted.
    const results = ids.length
      ? await db.selectFrom('lab_results').select(['request_id', (eb) => eb.fn.countAll<string | number>().as('n')])
        .where('request_id', 'in', ids)
        .where((eb) => eb.or([eb('status', 'is', null), eb('status', '!=', 'cancelled')]))
        .groupBy('request_id').execute()
      : [];
    const counts = new Map(results.map((r) => [String(r.request_id), Number(r.n)]));
    return {
      rows: rows.map((r) => ({
        authoredAt: r.authored_at,
        panel: r.panel_desc ?? r.panel_code,
        requester: r.requester_display ?? r.requester_code,
        status: r.status,
        resultCount: counts.get(r.id) ?? 0,
      })),
      total: Number(counted?.n ?? 0),
    };
  }

  async function rowsByIds(ids: string[], opts: { unmask: boolean }): Promise<PatientRow[]> {
    if (!ids.length) return [];
    const records: Array<Record<string, unknown>> = [];
    for (const part of chunks(ids)) {
      records.push(...await db.selectFrom('patients').select([...PATIENT_COLUMNS]).where('id', 'in', part).execute());
    }
    const built = await build(records as PatientRecord[], opts.unmask, false);
    const byId = new Map(built.map(({ record, ...row }) => [record.id, row]));
    return ids.map((id) => byId.get(id)).filter((r): r is PatientRow => r !== undefined);
  }

  return {
    list,
    find,
    get: async (ref, opts) => getById(requireId(ref), opts),
    getById,
    idForRef,
    requests: async (ref, q) => requestsById(requireId(ref), q),
    requestsById,
    rowsByIds,
  };
}
