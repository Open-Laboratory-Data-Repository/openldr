import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const mocks = vi.hoisted(() => ({ createTerminologyContext: vi.fn(), recordAuditEvent: vi.fn() }));

vi.mock('@openldr/config', () => ({ loadConfig: vi.fn(() => ({ config: true })) }));
vi.mock('./cli-actor', () => ({ cliActor: () => ({ actorType: 'cli', actorId: null, actorName: 'tester' }) }));
// The shared term and value set code runs for real. Only the context and the audit write are faked.
vi.mock('@openldr/bootstrap', async () => ({
  ...await import('../../bootstrap/src/terminology-writes'),
  createTerminologyContext: mocks.createTerminologyContext,
  recordAuditEvent: mocks.recordAuditEvent,
}));

import { runTermAdd, runTermImport, runTermSet, runValueSetImport } from './terminology-terms';

const TERM = { system: 'http://x', code: 'A1', display: 'Alpha', status: 'ACTIVE', shortName: null, class: null, unit: null, replacedBy: null, metadata: null, mappingCount: 0 };

describe('terminology term and valueset writes', () => {
  let out: string;
  let err: string;
  let admin: {
    codingSystems: { list: ReturnType<typeof vi.fn> };
    terms: { createIfAbsent: ReturnType<typeof vi.fn>; patch: ReturnType<typeof vi.fn>; importRows: ReturnType<typeof vi.fn> };
    valueSets: { getByUrl: ReturnType<typeof vi.fn>; importFhir: ReturnType<typeof vi.fn>; importFhirCatalog: ReturnType<typeof vi.fn> };
  };
  const close = vi.fn();
  const dir = mkdtempSync(join(tmpdir(), 'term-cli-'));

  beforeEach(() => {
    vi.clearAllMocks();
    out = '';
    err = '';
    admin = {
      codingSystems: { list: vi.fn(async () => [{ id: 'cs-x', url: 'http://x', systemCode: 'X' }]) },
      terms: {
        createIfAbsent: vi.fn(async (input: Record<string, unknown>) => ({ ...TERM, ...input })),
        patch: vi.fn(async (_s: string, _c: string, fields: Record<string, unknown>) => ({ ...TERM, ...fields })),
        importRows: vi.fn(async (rows: unknown[]) => ({ imported: rows.length })),
      },
      valueSets: {
        getByUrl: vi.fn(async (): Promise<unknown> => null),
        importFhir: vi.fn(async () => ({ id: 'vs-1', url: 'http://vs' })),
        importFhirCatalog: vi.fn(async () => ({ imported: 1, skipped: 1, valueSet: null })),
      },
    };
    mocks.createTerminologyContext.mockResolvedValue({ admin, audit: {}, logger: {}, close });
    vi.spyOn(process.stdout, 'write').mockImplementation((s) => { out += String(s); return true; });
    vi.spyOn(process.stderr, 'write').mockImplementation((s) => { err += String(s); return true; });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  describe('term add', () => {
    it('adds a new term by system id, ACTIVE by default, and audits term.create', async () => {
      expect(await runTermAdd('cs-x', 'A1', { display: 'Alpha', shortName: 'A', json: false })).toBe(0);
      expect(admin.terms.createIfAbsent).toHaveBeenCalledWith({
        system: 'http://x', code: 'A1', display: 'Alpha', status: 'ACTIVE', shortName: 'A', class: null, unit: null, replacedBy: null, metadata: null,
      });
      expect(out).toBe('added term http://x|A1 (Alpha)\n');
      expect(mocks.recordAuditEvent.mock.calls[0][2]).toMatchObject({ action: 'term.create', entityId: 'A1', metadata: { system: 'http://x' } });
      expect(close).toHaveBeenCalled();
    });

    it('never overwrites a term already there, and points to term set', async () => {
      admin.terms.createIfAbsent.mockResolvedValue(null);
      expect(await runTermAdd('http://x', 'A1', { display: 'Alpha', json: false })).toBe(1);
      expect(err).toBe('terminology term add refused: http://x|A1 is already here. Change it with "openldr terminology term set".\n');
      expect(mocks.recordAuditEvent).not.toHaveBeenCalled();
    });

    it('refuses a bad status before opening the database', async () => {
      expect(await runTermAdd('cs-x', 'A1', { display: 'Alpha', status: 'gone', json: false })).toBe(1);
      expect(err).toMatch(/^terminology term add refused: status: /);
      expect(mocks.createTerminologyContext).not.toHaveBeenCalled();
    });
  });

  describe('term set', () => {
    it('sends only the fields given, reads none as clearing, and audits term.update', async () => {
      expect(await runTermSet('cs-x', 'A1', { display: 'Alpha 2', unit: 'none', status: 'deprecated', force: true, json: false })).toBe(0);
      expect(admin.terms.patch).toHaveBeenCalledWith('http://x', 'A1', { display: 'Alpha 2', status: 'DEPRECATED', unit: null });
      expect(mocks.recordAuditEvent.mock.calls[0][2]).toMatchObject({ action: 'term.update', entityId: 'A1' });
    });

    it('refuses without --force before opening the database', async () => {
      expect(await runTermSet('cs-x', 'A1', { display: 'x', json: false })).toBe(1);
      expect(err).toBe('terminology term set refused: it changes a stored term. Run it again with --force.\n');
      expect(mocks.createTerminologyContext).not.toHaveBeenCalled();
    });

    it('refuses nothing to change, and a bad status, before opening the database', async () => {
      expect(await runTermSet('cs-x', 'A1', { json: false })).toBe(1);
      expect(await runTermSet('cs-x', 'A1', { status: 'gone', json: false })).toBe(1);
      expect(err).toContain('give at least one of --display, --status, --short-name, --class, --unit or --replaced-by');
      expect(err).toContain('--status must be ACTIVE, DRAFT, DEPRECATED or DISABLED');
      expect(mocks.createTerminologyContext).not.toHaveBeenCalled();
    });

    it('reports a term that is not there', async () => {
      admin.terms.patch.mockRejectedValue(Object.assign(new Error('term not found: http://x|NOPE'), { kind: 'not-found' }));
      expect(await runTermSet('cs-x', 'NOPE', { display: 'x', force: true, json: false })).toBe(1);
      expect(err).toBe('terminology term set failed: term not found: http://x|NOPE\n');
    });
  });

  describe('term import', () => {
    it('refuses without --force before opening the database', async () => {
      expect(await runTermImport('cs-x', join(dir, 'none.csv'), { json: false })).toBe(1);
      expect(err).toBe('terminology term import refused: an import adds terms and replaces the ones it names. Run it again with --force.\n');
      expect(mocks.createTerminologyContext).not.toHaveBeenCalled();
    });

    it('reads the CSV, sends every row in one call with ACTIVE as the default status, and audits term.import', async () => {
      const file = join(dir, 'terms.csv');
      writeFileSync(file, 'code,display\nA1,Alpha\nB2,Beta\n');
      expect(await runTermImport('cs-x', file, { force: true, json: false })).toBe(0);
      expect(admin.terms.importRows).toHaveBeenCalledTimes(1);
      const rows = admin.terms.importRows.mock.calls[0][0] as { code: string; status: string; system: string }[];
      expect(rows.map((r) => [r.system, r.code, r.status])).toEqual([['http://x', 'A1', 'ACTIVE'], ['http://x', 'B2', 'ACTIVE']]);
      expect(out).toBe('imported 2 terms into http://x\n');
      expect(mocks.recordAuditEvent.mock.calls[0][2]).toMatchObject({ action: 'term.import', entityId: 'http://x', metadata: { systemId: 'cs-x', result: { imported: 2 } } });
    });
  });

  describe('valueset import', () => {
    it('imports a new value set under a publisher and audits it', async () => {
      const file = join(dir, 'vs.json');
      writeFileSync(file, JSON.stringify({ resourceType: 'ValueSet', url: 'http://vs' }));
      expect(await runValueSetImport(file, { publisher: 'pub-1', force: true, json: false })).toBe(0);
      expect(admin.valueSets.importFhir).toHaveBeenCalledWith({ resourceType: 'ValueSet', url: 'http://vs' }, { publisherId: 'pub-1' });
      expect(out).toBe('imported value set vs-1 (http://vs)\n');
      expect(mocks.recordAuditEvent.mock.calls[0][2]).toMatchObject({ action: 'value_set.import', entityId: 'vs-1' });
    });

    it('refuses every single value set without --force, before opening the database', async () => {
      const file = join(dir, 'vs2.json');
      writeFileSync(file, JSON.stringify({ resourceType: 'ValueSet', url: 'http://vs' }));
      expect(await runValueSetImport(file, { json: false })).toBe(1);
      expect(err).toBe('terminology valueset import refused: a value set replaces the one with the same url, if there is one. Run it again with --force.\n');
      expect(mocks.createTerminologyContext).not.toHaveBeenCalled();
    });

    it('says it replaced a value set with the same url, with --force', async () => {
      admin.valueSets.getByUrl.mockResolvedValue({ id: 'vs-0', url: 'http://vs' });
      const file = join(dir, 'vs3.json');
      writeFileSync(file, JSON.stringify({ resourceType: 'ValueSet', url: 'http://vs' }));
      expect(await runValueSetImport(file, { force: true, json: false })).toBe(0);
      expect(out).toBe('replaced value set vs-1 (http://vs)\n');
    });

    it('imports a catalog, which skips value sets already here', async () => {
      const file = join(dir, 'catalog.json');
      writeFileSync(file, JSON.stringify({ valueSets: [{ resourceType: 'ValueSet', url: 'http://vs' }] }));
      expect(await runValueSetImport(file, { json: false })).toBe(0);
      expect(out).toBe('imported 1 value sets, skipped 1 already here\n');
    });

    it('refuses a file that is not JSON before opening the database', async () => {
      const file = join(dir, 'bad.json');
      writeFileSync(file, 'nope');
      expect(await runValueSetImport(file, { json: false })).toBe(1);
      expect(err).toBe(`terminology valueset import refused: ${file} is not a JSON file\n`);
      expect(mocks.createTerminologyContext).not.toHaveBeenCalled();
    });
  });
});
