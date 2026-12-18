import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// `openldr forms import, publish, set-status, copy, delete, export, export-bundle`. The form-admin
// functions are the real ones the routes call; the form store is an in-memory fake, and the open rule
// is the real bootstrap one. These pin what each command reads, refuses, writes, audits and prints.
const LAB_ORDER = JSON.parse(readFileSync(path.join(__dirname, '../../../examples/forms/lab-order.form.json'), 'utf8')) as Record<string, unknown>;

const mocks = vi.hoisted(() => ({
  audit: vi.fn(), opened: 0, store: null as unknown as ReturnType<typeof makeStore>,
  // The value sets on the install, by url, as the terminology admin store expands them.
  lists: {} as Record<string, Array<{ system: string; code: string; display: string | null }>>,
}));

function makeStore() {
  const forms = new Map<string, Record<string, unknown>>();
  const versions = new Map<string, Array<{ version: number; questionnaire: unknown }>>();
  let n = 0;
  return {
    forms, versions,
    async list() { return [...forms.values()]; },
    async get(id: string) { return forms.get(id) ?? null; },
    async create(input: Record<string, unknown>) {
      const f = { ...input, id: `form-${++n}`, status: 'draft' };
      forms.set(f.id, f);
      return f;
    },
    async publish(id: string, input: { versionLabel: string | null; actorId: string | null }) {
      const f = { ...forms.get(id)!, status: 'published', versionLabel: input.versionLabel, publishedBy: input.actorId };
      forms.set(id, f);
      versions.set(id, [{ version: 1, questionnaire: { resourceType: 'Questionnaire', id } }]);
      return f;
    },
    async setStatus(id: string, status: string) {
      const f = { ...forms.get(id)!, status };
      forms.set(id, f);
      return f;
    },
    async duplicate(id: string) {
      const src = forms.get(id)!;
      const f = { ...src, id: `form-${++n}`, name: `${String(src.name)} (copy)`, status: 'draft' };
      forms.set(f.id, f);
      return f;
    },
    async delete(id: string) { forms.delete(id); },
    async listVersions(id: string) { return versions.get(id) ?? []; },
    async getVersion(id: string, version: number) { return (versions.get(id) ?? []).find((v) => v.version === version) ?? null; },
  };
}

vi.mock('@openldr/bootstrap', async () => {
  const admin = await vi.importActual<typeof import('../../bootstrap/src/form-admin')>('../../bootstrap/src/form-admin');
  const access = await vi.importActual<typeof import('../../bootstrap/src/form-access')>('../../bootstrap/src/form-access');
  const lists: Record<string, { open: string[]; submit: string[] }> = { 'form-locked': { open: ['r-clerk'], submit: [] } };
  const accessStore = {
    async get(id: string) { return lists[id] ?? { open: [], submit: [] }; },
    async forForms(ids: string[]) { return new Map(ids.filter((id) => lists[id]).map((id) => [id, lists[id]!])); },
  };
  return {
    ...admin,
    formUserOf: access.formUserOf,
    formOpenRule: access.formOpenRule,
    recordAuditEvent: mocks.audit,
    createAppContext: async () => {
      mocks.opened++;
      return {
        forms: mocks.store,
        formAccess: access.formAccess({ access: accessStore as never }),
        users: { async get() { return null; } },
        dataScopes: { async get() { return { limited: false }; } },
        terminology: { admin: { valueSets: {
          async getByUrl(url: string) { return mocks.lists[url] ? { id: `id:${url}`, url, codeCount: 0 } : null; },
          // An export works the codes out in memory; `expand` would rewrite the stored codes.
          async expandUnsaved(id: string) { const codes = mocks.lists[id.slice(3)]!; return { codes, total: codes.length }; },
          async expand() { throw new Error('an export must not write stored codes'); },
        } } },
        close: async () => {},
      };
    },
  };
});
vi.mock('@openldr/config', () => ({ loadConfig: () => ({}) }));

import { runFormsCopy, runFormsDelete, runFormsExport, runFormsExportBundle, runFormsImport, runFormsPublish, runFormsStatus } from './forms-admin';
import { resetServedHandoffForTests, setServedHandoff } from './served';
import { fromQuestionnaire, sampleForms, toQuestionnaire } from '@openldr/forms';
type Questionnaire = ReturnType<typeof toQuestionnaire>;
type QuestionnaireItem = NonNullable<Questionnaire['item']>[number];
type ValueSet = { resourceType: string; id?: string; url?: string; status?: string; expansion?: { total?: number; contains?: unknown[] } };

const out = () => vi.mocked(process.stdout.write).mock.calls.map((c) => String(c[0])).join('');
const err = () => vi.mocked(process.stderr.write).mock.calls.map((c) => String(c[0])).join('');
const dir = () => mkdtempSync(path.join(os.tmpdir(), 'forms-admin-'));
const OPTS = { json: false };

function serve(capabilities: string[], roleIds: string[] = ['r-viewer']) {
  setServedHandoff({
    path: 'forms export', argv: [], runDir: '/tmp/x', keptDirs: [],
    caller: { id: 'u1', username: 'ada', displayName: null, keyName: null, roleIds, capabilities, dataScope: { limited: false } },
  });
}

function seed(id: string, extra: Record<string, unknown> = {}) {
  mocks.store.forms.set(id, { id, name: 'Lab order', status: 'draft', versionLabel: 'v1', schema: LAB_ORDER, ...extra });
}

describe('forms admin commands', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.store = makeStore();
    mocks.opened = 0;
    mocks.lists = {};
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });
  afterEach(() => resetServedHandoffForTests());

  it('import adds a draft from a definition file and audits form.create', async () => {
    const file = path.join(dir(), 'lab-order.form.json');
    writeFileSync(file, JSON.stringify(LAB_ORDER));
    expect(await runFormsImport(file, OPTS)).toBe(0);
    const created = [...mocks.store.forms.values()][0]!;
    expect(created).toMatchObject({ name: LAB_ORDER.name, status: 'draft', targetPages: ['forms'], schema: LAB_ORDER });
    expect(mocks.audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ actorType: 'cli' }), expect.objectContaining({ action: 'form.create', entityId: created.id }));
    expect(out()).toContain(`as ${String(created.id)} (draft)`);
  });

  it('import refuses a file that is not JSON or has no name, without opening the app', async () => {
    const d = dir();
    writeFileSync(path.join(d, 'bad.json'), '{ nope');
    writeFileSync(path.join(d, 'noname.json'), JSON.stringify({ fields: [], sections: [] }));
    expect(await runFormsImport(path.join(d, 'bad.json'), OPTS)).toBe(1);
    expect(err()).toContain('is not valid JSON');
    expect(await runFormsImport(path.join(d, 'noname.json'), OPTS)).toBe(1);
    expect(err()).toContain('has no form name');
    expect(mocks.opened).toBe(0);
  });

  it('import refuses a malformed Questionnaire as a file, without opening the app', async () => {
    const file = path.join(dir(), 'broken.questionnaire.json');
    writeFileSync(file, JSON.stringify({ resourceType: 'Questionnaire', title: 'Broken', item: 'not a list' }));
    expect(await runFormsImport(file, OPTS)).toBe(1);
    expect(err()).toContain(`forms import refused: ${file} is not a Questionnaire this can read`);
    expect(mocks.opened).toBe(0);
  });

  it('import refuses a definition without fields and sections, as the route does', async () => {
    const file = path.join(dir(), 'thin.json');
    writeFileSync(file, JSON.stringify({ name: 'Thin' }));
    expect(await runFormsImport(file, OPTS)).toBe(1);
    expect(err()).toContain('forms import refused:');
    expect(mocks.store.forms.size).toBe(0);
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it('publish passes the label, and the signed-in caller as the publisher', async () => {
    seed('f1');
    serve(['forms.publish']);
    expect(await runFormsPublish('f1', { json: false, label: 'v2' })).toBe(0);
    expect(mocks.store.forms.get('f1')).toMatchObject({ status: 'published', versionLabel: 'v2', publishedBy: 'u1' });
    expect(mocks.audit).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ action: 'form.publish', entityId: 'f1' }));
    expect(out()).toContain('published f1 as v2');
  });

  it('a local publish has no publisher id, and an unknown form is refused with no audit', async () => {
    seed('f1');
    expect(await runFormsPublish('f1', OPTS)).toBe(0);
    expect(mocks.store.forms.get('f1')).toMatchObject({ publishedBy: null });
    mocks.audit.mockClear();
    expect(await runFormsPublish('nope', OPTS)).toBe(1);
    expect(err()).toContain('forms publish refused: not found');
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it('set-status archives or drafts, refuses published, and says what archiving does', async () => {
    seed('f1', { status: 'published' });
    expect(await runFormsStatus('f1', 'published', OPTS)).toBe(1);
    expect(err()).toContain('use forms publish to publish');
    expect(mocks.opened).toBe(0);
    expect(await runFormsStatus('f1', 'archived', OPTS)).toBe(1);
    expect(err()).toContain('re-run with --force');
    expect(mocks.opened).toBe(0);
    expect(mocks.store.forms.get('f1')).toMatchObject({ status: 'published' });
    expect(await runFormsStatus('f1', 'archived', { json: false, force: true })).toBe(0);
    expect(mocks.store.forms.get('f1')).toMatchObject({ status: 'archived' });
    expect(out()).toContain('labs that sync forms from here stop offering it');
    expect(mocks.audit).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ action: 'form.status', entityId: 'f1' }));
    expect(await runFormsStatus('f1', 'draft', OPTS)).toBe(0);
    expect(mocks.store.forms.get('f1')).toMatchObject({ status: 'draft' });
  });

  it('copy makes a new draft and audits form.duplicate against the copy', async () => {
    seed('f1', { status: 'published' });
    expect(await runFormsCopy('f1', OPTS)).toBe(0);
    const copy = [...mocks.store.forms.values()].find((f) => f.id !== 'f1')!;
    expect(copy).toMatchObject({ status: 'draft', name: 'Lab order (copy)' });
    expect(mocks.audit).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ action: 'form.duplicate', entityId: copy.id, metadata: { sourceFormId: 'f1' } }));
  });

  it('delete refuses without --force before opening the app, and deletes with it', async () => {
    seed('f1');
    expect(await runFormsDelete('f1', { json: false, force: false })).toBe(1);
    expect(err()).toContain('re-run with --force');
    expect(mocks.opened).toBe(0);
    expect(mocks.store.forms.has('f1')).toBe(true);
    expect(await runFormsDelete('f1', { json: false, force: true })).toBe(0);
    expect(mocks.store.forms.has('f1')).toBe(false);
    expect(mocks.audit).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ action: 'form.delete', entityId: 'f1', after: null }));
  });

  it('export writes the form as a Questionnaire', async () => {
    seed('f1');
    const file = path.join(dir(), 'q.json');
    expect(await runFormsExport('f1', { json: false, out: file })).toBe(0);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ resourceType: 'Questionnaire' });
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it('export puts the codes of every list field in a contained ValueSet the item points at', async () => {
    const facility = sampleForms.find((f) => f.name === 'Facility')!;
    const country = facility.fields.find((f) => f.apiProperty === 'country')!.valueSetUrl!;
    const status = facility.fields.find((f) => f.apiProperty === 'status')!.valueSetUrl!;
    // A country list as long as the real one (249 entries) still exports whole.
    mocks.lists[country] = Array.from({ length: 249 }, (_, i) => ({ system: 'urn:iso:std:iso:3166', code: `C${i}`, display: `Country ${i}` }));
    mocks.lists[status] = [{ system: 'urn:openldr:cs:location-status', code: 'active', display: 'Active' }];
    // The level list is not on this install: its item keeps the plain url, as before.
    seed('form-sample-facility', { name: 'Facility', schema: facility });
    const file = path.join(dir(), 'q.json');
    expect(await runFormsExport('form-sample-facility', { json: false, out: file })).toBe(0);

    const q = JSON.parse(readFileSync(file, 'utf8')) as Questionnaire;
    const items: QuestionnaireItem[] = [];
    const walk = (list: QuestionnaireItem[] = []) => { for (const it of list) { items.push(it); walk(it.item); } };
    walk(q.item);
    const byProp = (p: string) => items.find((it) => it.linkId === facility.fields.find((f) => f.apiProperty === p)!.id)!;
    const contained = (q.contained ?? []) as unknown as ValueSet[];
    const listOf = (it: QuestionnaireItem) => contained.find((r) => `#${r.id}` === it.answerValueSet);

    expect(listOf(byProp('country'))).toMatchObject({ resourceType: 'ValueSet', url: country, status: 'active', expansion: { total: 249 } });
    expect(listOf(byProp('country'))!.expansion!.contains).toHaveLength(249);
    expect(listOf(byProp('country'))!.expansion!.contains![0]).toEqual({ system: 'urn:iso:std:iso:3166', code: 'C0', display: 'Country 0' });
    expect(listOf(byProp('status'))!.expansion!.contains).toEqual([{ system: 'urn:openldr:cs:location-status', code: 'active', display: 'Active' }]);
    expect(byProp('level').answerValueSet).toBe(facility.fields.find((f) => f.apiProperty === 'level')!.valueSetUrl);
    expect(contained).toHaveLength(2);
    // A FHIR item may not carry both answerValueSet and answerOption (que-4).
    expect(items.every((it) => !(it.answerValueSet && it.answerOption))).toBe(true);
  });

  it('an exported form with its lists imports with the same fields as before', async () => {
    const facility = sampleForms.find((f) => f.name === 'Facility')!;
    for (const f of facility.fields) if (f.valueSetUrl) mocks.lists[f.valueSetUrl] = [{ system: 'urn:x', code: 'a', display: 'A' }];
    seed('form-sample-facility', { name: 'Facility', schema: facility });
    const file = path.join(dir(), 'q.json');
    expect(await runFormsExport('form-sample-facility', { json: false, out: file })).toBe(0);
    expect(((JSON.parse(readFileSync(file, 'utf8')) as Questionnaire).contained ?? []).length).toBeGreaterThan(0);

    expect(await runFormsImport(file, OPTS)).toBe(0);
    const created = [...mocks.store.forms.values()].find((f) => f.id !== 'form-sample-facility')!;
    // What the plain Questionnaire (no codes) imports as: the meaning the lists must not change.
    const plain = fromQuestionnaire(toQuestionnaire(facility));
    expect((created.schema as { fields: unknown }).fields).toEqual(plain.fields);
    expect((created.schema as { sections: unknown }).sections).toEqual(plain.sections);
  });

  it('export refuses a form the signed-in caller may not open, and writes nothing', async () => {
    seed('form-locked');
    serve(['forms.view'], ['r-viewer']);
    const file = path.join(dir(), 'q.json');
    expect(await runFormsExport('form-locked', { json: false, out: file })).toBe(1);
    expect(err()).toContain('forms export refused: not found');
    expect(existsSync(file)).toBe(false);
  });

  it('export-bundle writes the latest published version as a form-template zip', async () => {
    seed('f1', { versionLabel: '1.2.0' });
    const file = path.join(dir(), 'b.zip');
    expect(await runFormsExportBundle('f1', { json: false, out: file })).toBe(1);
    expect(err()).toContain('form has no published version to export');
    await mocks.store.publish('f1', { versionLabel: '1.2.0', actorId: null });
    expect(await runFormsExportBundle('f1', { json: true, out: file })).toBe(0);
    // A zip starts with PK; its manifest is pinned by the export-bundle route tests in apps/server.
    expect(readFileSync(file).subarray(0, 2).toString('latin1')).toBe('PK');
    expect(JSON.parse(out())).toMatchObject({ out: file, id: 'f1', fileName: 'lab-order-1.2.0.zip' });
  });
});
