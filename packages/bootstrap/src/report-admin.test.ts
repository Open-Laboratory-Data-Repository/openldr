import { beforeEach, describe, expect, it } from 'vitest';
import { makeMigratedDb } from '@openldr/db/testing';
import { createAppSettingsStore, createCustomQueryStore, createReportStore } from '@openldr/db';
import { createReportDesignStore } from '@openldr/report-designer';
import { createReportCategoriesService } from './report-categories';
import {
  addReportCategory, addReportDefChecked, copyReportDesign, type CategoryLock, createReportDef, createReportDesign, missingReportDefReferences,
  removeReportCategory, setReportDefStatus,
} from './report-admin';

type Db = Awaited<ReturnType<typeof makeMigratedDb>>;

/** A lock that runs `fn` and records which category it was taken on. Real runs use a Postgres
 *  advisory lock (reportCategoryLock), which pg-mem cannot hold. */
const locked: string[] = [];
const lock: CategoryLock = async (id, fn) => { locked.push(id); return fn(); };

function makeCtx(db: Db) {
  return {
    internalDb: db,
    reportDefs: createReportStore(db),
    reportDesigns: createReportDesignStore(db as never),
    reportCategories: createReportCategoriesService(createAppSettingsStore(db)),
  } as never as Parameters<typeof missingReportDefReferences>[0] & Parameters<typeof removeReportCategory>[0]
    & Parameters<typeof copyReportDesign>[0];
}

const design = {
  id: 'd1', name: 'Monthly', paper: 'A4', orientation: 'portrait', status: 'draft',
  pages: [{ id: 'p1', elements: [] }], parameters: [],
};
const report = {
  id: 'r1', name: 'Monthly report', description: '', category: 'amr', designId: 'd1', primaryQueryId: 'q1',
};

describe('report admin', () => {
  let db: Db;
  let ctx: ReturnType<typeof makeCtx>;
  beforeEach(async () => {
    db = await makeMigratedDb();
    ctx = makeCtx(db);
    locked.length = 0;
    await ctx.reportCategories.save([{ id: 'amr', label: 'AMR', order: 0 }]);
  });

  describe('createReportDef', () => {
    it('stores a valid report as a draft by default and returns its audit row', async () => {
      const r = await createReportDef(ctx, report);
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ id: 'r1', status: 'draft' });
      expect(r.audit).toMatchObject({ action: 'report-def.create', entityId: 'r1', before: null });
    });

    it('refuses a body without a name and stores nothing', async () => {
      const r = await createReportDef(ctx, { ...report, name: '' });
      expect(r.status).toBe(400);
      expect(r.audit).toBeUndefined();
      expect(await ctx.reportDefs.get('r1')).toBeUndefined();
    });
  });

  describe('missingReportDefReferences', () => {
    it('names each reference this install lacks', async () => {
      expect(await missingReportDefReferences(ctx, { designId: 'd1', primaryQueryId: 'q1', category: 'nope' }))
        .toBe('not found: design d1, query q1, category nope');
    });

    it('is null when the design, query and category all exist', async () => {
      await ctx.reportDesigns.create(design as never);
      await createCustomQueryStore(db).create({ id: 'q1', name: 'Q1', connectorId: 'c1', sql: 'select 1', params: [] });
      expect(await missingReportDefReferences(ctx, { designId: 'd1', primaryQueryId: 'q1', category: 'amr' })).toBeNull();
    });
  });

  describe('addReportDefChecked', () => {
    it('checks the references and saves under the category lock', async () => {
      await ctx.reportDesigns.create(design as never);
      await createCustomQueryStore(db).create({ id: 'q1', name: 'Q1', connectorId: 'c1', sql: 'select 1', params: [] });
      const r = await addReportDefChecked(ctx, { name: 'N', description: '', category: 'amr', designId: 'd1', primaryQueryId: 'q1', status: 'published' }, lock);
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ status: 'published', category: 'amr' });
      expect(locked).toEqual(['amr']);
    });

    it('refuses missing references inside the lock and stores nothing', async () => {
      const r = await addReportDefChecked(ctx, { name: 'N', description: '', category: 'amr', designId: 'dx', primaryQueryId: 'qx', status: 'draft' }, lock);
      expect(r).toMatchObject({ status: 400, body: { error: 'not found: design dx, query qx' } });
      expect(await ctx.reportDefs.list()).toEqual([]);
      expect(locked).toEqual(['amr']);
    });
  });

  describe('setReportDefStatus', () => {
    it('publishes a draft and keeps an edit saved in between', async () => {
      await createReportDef(ctx, report);
      await ctx.reportDefs.update('r1', { ...(await ctx.reportDefs.get('r1'))!, name: 'Edited elsewhere' });
      const r = await setReportDefStatus(ctx, 'r1', 'published');
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ status: 'published', name: 'Edited elsewhere' });
      expect(r.audit).toMatchObject({ action: 'report-def.update', before: { status: 'draft' }, after: { status: 'published' } });
    });

    it('the same status again changes nothing and records no audit row', async () => {
      await createReportDef(ctx, report);
      const r = await setReportDefStatus(ctx, 'r1', 'draft');
      expect(r.status).toBe(200);
      expect(r.audit).toBeUndefined();
    });

    it('refuses an unknown status and a missing report', async () => {
      await createReportDef(ctx, report);
      expect((await setReportDefStatus(ctx, 'r1', 'live')).status).toBe(400);
      expect((await setReportDefStatus(ctx, 'nope', 'published')).status).toBe(404);
    });
  });

  describe('createReportDesign and copyReportDesign', () => {
    it('refuses an image from outside the install, as the route does', async () => {
      const bad = { ...design, pages: [{ id: 'p1', elements: [
        { id: 'crest', kind: 'image', name: 'Crest', rect: { x: 0, y: 0, w: 1, h: 1 }, src: 'https://x/y.png' },
      ] }] };
      const r = await createReportDesign(ctx, bad);
      expect(r.status).toBe(400);
      expect((r.body as { error: string }).error).toMatch(/^invalid image source: crest/);
      expect(await ctx.reportDesigns.get('d1')).toBeUndefined();
    });

    it('copies a published design as a draft under a new id', async () => {
      await ctx.reportDesigns.create(design as never);
      await ctx.reportDesigns.publish('d1');
      const r = await copyReportDesign(ctx, 'd1');
      expect(r.status).toBe(201);
      const copy = r.body as { id: string; name: string; status: string; pages: unknown };
      expect(copy.id).toMatch(/^rt-/);
      expect(copy).toMatchObject({ name: 'Copy of Monthly', status: 'draft', pages: design.pages });
      expect(r.audit).toMatchObject({ action: 'report-design.create', entityId: copy.id });
      expect((await ctx.reportDesigns.get('d1'))?.status).toBe('published');
    });

    it('uses the given name, and gives 404 for a missing design', async () => {
      await ctx.reportDesigns.create(design as never);
      expect((await copyReportDesign(ctx, 'd1', 'Quarterly')).body).toMatchObject({ name: 'Quarterly' });
      expect((await copyReportDesign(ctx, 'nope')).status).toBe(404);
    });
  });

  describe('categories', () => {
    it('adds a category after the last one', async () => {
      const r = await addReportCategory(ctx, 'ops', 'Operations', 'cli');
      expect(r.status).toBe(200);
      expect(r.body).toEqual([{ id: 'amr', label: 'AMR', order: 0 }, { id: 'ops', label: 'Operations', order: 1 }]);
      expect(r.audit).toMatchObject({ action: 'report-category.update', before: { categories: [{ id: 'amr' }] } });
    });

    // Each add reads the stored list inside the update, not a copy read earlier. pg-mem has no row
    // lock, so two adds at the same moment are proved only on real Postgres, by
    // app-settings-store.live.test.ts in @openldr/db.
    it('a second add sees the first', async () => {
      await addReportCategory(ctx, 'a', 'A');
      await addReportCategory(ctx, 'b', 'B');
      expect((await ctx.reportCategories.list()).map((c) => c.id).sort()).toEqual(['a', 'amr', 'b']);
    });

    it('refuses a duplicate id and an empty label', async () => {
      expect((await addReportCategory(ctx, 'amr', 'Again')).status).toBe(409);
      expect((await addReportCategory(ctx, 'x', '  ')).status).toBe(400);
      expect(await ctx.reportCategories.list()).toHaveLength(1);
    });

    it('refuses to remove a category a report uses, and names the report', async () => {
      await createReportDef(ctx, report);
      const r = await removeReportCategory(ctx, 'amr', null, lock);
      expect(r.status).toBe(409);
      expect((r.body as { error: string }).error).toBe('category amr is used by 1 report(s): r1');
      expect(locked).toEqual(['amr']);
      expect(await ctx.reportCategories.list()).toHaveLength(1);
    });

    it('removes an unused category, and gives 404 for a missing one', async () => {
      await addReportCategory(ctx, 'ops', 'Operations');
      const r = await removeReportCategory(ctx, 'ops', null, lock);
      expect(r.status).toBe(200);
      expect(r.body).toEqual([{ id: 'amr', label: 'AMR', order: 0 }]);
      expect((await removeReportCategory(ctx, 'ops', null, lock)).status).toBe(404);
    });
  });
});
