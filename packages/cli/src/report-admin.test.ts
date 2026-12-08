import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makeMigratedDb } from '@openldr/db/testing';
import { createAppSettingsStore, createCustomQueryStore, createReportStore } from '@openldr/db';
import { createReportDesignStore } from '@openldr/report-designer';

// `openldr report-def add, set-status, categories` and `report-design copy`. The report-admin
// functions are the real ones the routes call, on real stores over pg-mem. These pin what each
// command checks, refuses, stores, audits and prints.

const mocks = vi.hoisted(() => ({ audit: vi.fn(), ctx: null as unknown as Record<string, unknown> }));

vi.mock('@openldr/bootstrap', async () => {
  const admin = await vi.importActual<typeof import('../../bootstrap/src/report-admin')>('../../bootstrap/src/report-admin');
  // A pass-through lock: the real one is a Postgres advisory lock, which pg-mem cannot hold.
  const reportCategoryLock = () => <T>(_id: string, fn: () => Promise<T>) => fn();
  return { ...admin, reportCategoryLock, recordAuditEvent: mocks.audit, createAppContext: async () => mocks.ctx };
});
vi.mock('@openldr/config', () => ({ loadConfig: () => ({}) }));

import { createReportCategoriesService } from '../../bootstrap/src/report-categories';
import {
  runReportCategoriesAdd, runReportCategoriesList, runReportCategoriesRemove, runReportDefAdd, runReportDefSetStatus,
  runReportDesignCopy,
} from './report-admin';

const out = () => vi.mocked(process.stdout.write).mock.calls.map((c) => String(c[0])).join('');
const err = () => vi.mocked(process.stderr.write).mock.calls.map((c) => String(c[0])).join('');
const ADD = { name: 'Monthly report', design: 'd1', query: 'q1', category: 'amr', draft: false, json: false };

type Ctx = {
  internalDb: Awaited<ReturnType<typeof makeMigratedDb>>;
  reportDefs: ReturnType<typeof createReportStore>;
  reportDesigns: ReturnType<typeof createReportDesignStore>;
  reportCategories: ReturnType<typeof createReportCategoriesService>;
};
const ctx = () => mocks.ctx as unknown as Ctx;

describe('report admin commands', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    const db = await makeMigratedDb();
    mocks.ctx = {
      cfg: { INTERNAL_DATABASE_URL: 'postgres://unused' },
      internalDb: db,
      reportDefs: createReportStore(db),
      reportDesigns: createReportDesignStore(db as never),
      reportCategories: createReportCategoriesService(createAppSettingsStore(db)),
      close: async () => {},
    };
    await ctx().reportCategories.save([{ id: 'amr', label: 'AMR', order: 0 }]);
    await ctx().reportDesigns.create({
      id: 'd1', name: 'Monthly', paper: 'A4', orientation: 'portrait', status: 'draft', pages: [{ id: 'p1', elements: [] }], parameters: [],
    } as never);
    await createCustomQueryStore(db).create({ id: 'q1', name: 'Q1', connectorId: 'c1', sql: 'select 1', params: [] });
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  describe('report-def add', () => {
    it('adds a published report, as New report does, and audits it', async () => {
      expect(await runReportDefAdd(ADD)).toBe(0);
      const [r] = await ctx().reportDefs.list();
      expect(r).toMatchObject({ name: 'Monthly report', designId: 'd1', primaryQueryId: 'q1', category: 'amr', status: 'published' });
      expect(r!.id).toMatch(/^r-/);
      expect(out()).toBe(`added ${r!.id} (Monthly report), published\n`);
      expect(mocks.audit).toHaveBeenCalledWith(mocks.ctx, expect.objectContaining({ actorType: 'cli' }), expect.objectContaining({ action: 'report-def.create', entityId: r!.id }));
    });

    it('keeps it a draft with --draft', async () => {
      await runReportDefAdd({ ...ADD, draft: true });
      expect((await ctx().reportDefs.list())[0]).toMatchObject({ status: 'draft' });
    });

    it('refuses a design, query or category this install lacks, and stores nothing', async () => {
      expect(await runReportDefAdd({ ...ADD, design: 'dx', query: 'qx', category: 'cx' })).toBe(1);
      expect(err()).toBe('report-def add refused: not found: design dx, query qx, category cx\n');
      expect(await ctx().reportDefs.list()).toEqual([]);
      expect(mocks.audit).not.toHaveBeenCalled();
    });

    it('refuses an empty name', async () => {
      expect(await runReportDefAdd({ ...ADD, name: '  ' })).toBe(1);
      expect(err()).toBe('report-def add refused: --name is empty\n');
    });
  });

  describe('report-def set-status', () => {
    it('unpublishes a report and prints its status', async () => {
      await runReportDefAdd(ADD);
      const id = (await ctx().reportDefs.list())[0]!.id;
      vi.mocked(process.stdout.write).mockClear();
      mocks.audit.mockClear();
      expect(await runReportDefSetStatus(id, 'draft', { json: false })).toBe(0);
      expect(out()).toBe(`${id} is draft\n`);
      expect(mocks.audit).toHaveBeenCalledWith(mocks.ctx, expect.anything(), expect.objectContaining({ action: 'report-def.update' }));
    });

    it('refuses a status other than draft or published', async () => {
      expect(await runReportDefSetStatus('r1', 'live', { json: false })).toBe(1);
      expect(err()).toBe('report-def set-status refused: status must be draft or published\n');
    });
  });

  describe('report-design copy', () => {
    it('copies a design as a draft and prints the new id', async () => {
      expect(await runReportDesignCopy('d1', { name: 'Quarterly', json: true })).toBe(0);
      const body = JSON.parse(out()) as { id: string; name: string; status: string };
      expect(body).toMatchObject({ name: 'Quarterly', status: 'draft' });
      expect(await ctx().reportDesigns.get(body.id)).toBeDefined();
    });

    it('says when the design is missing', async () => {
      expect(await runReportDesignCopy('nope', { json: false })).toBe(1);
      expect(err()).toBe('report-design copy refused: not found\n');
    });
  });

  describe('report-def categories', () => {
    it('lists, adds and removes a category', async () => {
      expect(await runReportCategoriesAdd('ops', 'Operations', { json: false })).toBe(0);
      expect(await runReportCategoriesList({ json: false })).toBe(0);
      expect(out()).toBe('added category ops\namr\tAMR\nops\tOperations\n');
      expect(await runReportCategoriesRemove('ops', { force: true, json: false })).toBe(0);
      expect((await ctx().reportCategories.list()).map((c) => c.id)).toEqual(['amr']);
    });

    it('refuses remove without --force and does not open the app', async () => {
      mocks.ctx = { ...mocks.ctx, reportCategories: null };
      expect(await runReportCategoriesRemove('amr', { force: false, json: false })).toBe(1);
      expect(err()).toBe('report-def categories remove refused: this removes category amr; re-run with --force\n');
    });

    it('refuses to remove a category a report uses', async () => {
      await runReportDefAdd(ADD);
      const id = (await ctx().reportDefs.list())[0]!.id;
      expect(await runReportCategoriesRemove('amr', { force: true, json: false })).toBe(1);
      expect(err()).toBe(`report-def categories remove refused: category amr is used by 1 report(s): ${id}\n`);
      expect(await ctx().reportCategories.list()).toHaveLength(1);
    });
  });
});
