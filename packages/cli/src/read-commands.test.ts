import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockCtx = vi.hoisted(() => ({
  close: vi.fn(),
  users: { list: vi.fn() },
  roles: { rolesForUser: vi.fn() },
  audit: { list: vi.fn() },
  forms: { list: vi.fn() },
}));

vi.mock('@openldr/config', () => ({
  loadConfig: vi.fn(() => ({ config: true })),
}));

vi.mock('@openldr/bootstrap', () => ({
  createAppContext: vi.fn(async () => mockCtx),
}));

import { runAuditList } from './audit';
import { runFormsList } from './forms';
import { runUsersList } from './user';

describe('read-only list commands', () => {
  let writeSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true) as unknown as ReturnType<typeof vi.fn>;
  });

  afterEach(() => {
    writeSpy.mockRestore();
  });

  it('lists users as JSON and closes the app context', async () => {
    const users = [
      {
        id: 'user-12345678',
        username: 'alice',
        displayName: 'Alice Example',
        email: 'alice@example.test',
        // The old column. It grants nothing, so the list shows the role store instead.
        roles: ['lab_admin'],
        status: 'active',
        subject: 'sub-alice',
      },
    ];
    mockCtx.users.list.mockResolvedValueOnce(users);
    mockCtx.roles.rolesForUser.mockResolvedValueOnce([{ slug: 'lab_technician' }]);

    await expect(runUsersList({ json: true })).resolves.toBe(0);

    expect(mockCtx.users.list).toHaveBeenCalledTimes(1);
    expect(mockCtx.roles.rolesForUser).toHaveBeenCalledWith('sub-alice');
    expect(writeSpy).toHaveBeenCalledWith(JSON.stringify([{ ...users[0], roles: ['lab_technician'] }], null, 2) + '\n');
    expect(mockCtx.close).toHaveBeenCalledTimes(1);
  });

  it('passes audit filters through and prints tab-separated rows', async () => {
    mockCtx.audit.list.mockResolvedValueOnce([
      {
        id: 'audit-1',
        occurredAt: '2026-06-16T10:00:00.000Z',
        actorName: 'system',
        action: 'form.publish',
        entityType: 'form',
        entityId: 'form-1',
      },
    ]);

    await expect(runAuditList({ action: 'form.publish', entity: 'form', from: '2026-06-01', to: '2026-06-16', json: false })).resolves.toBe(0);

    expect(mockCtx.audit.list).toHaveBeenCalledWith({
      actorId: undefined,
      entityType: 'form',
      entityId: undefined,
      action: 'form.publish',
      from: '2026-06-01',
      to: '2026-06-16',
      limit: 101,
      offset: 0,
    });
    expect(writeSpy).toHaveBeenCalledWith('2026-06-16T10:00:00.000Z\tsystem\tform.publish\tform\tform-1\n');
    expect(mockCtx.close).toHaveBeenCalledTimes(1);
  });

  // Finding 2 (Task 6 review): the two-line pass-through in audit.ts — parseWhereFlags' output
  // reaching ctx.audit.list as `filters`/`sorts` — was unproven. table-query-flags.test.ts only
  // proves the parser in isolation; the test above only proves the empty-where/-sort case.
  it('passes non-empty --where/--sort through to ctx.audit.list as filters/sorts', async () => {
    mockCtx.audit.list.mockResolvedValueOnce([]);

    await expect(
      runAuditList({
        where: ['action:eq:form.create'],
        sort: ['-occurredAt'],
        json: false,
      }),
    ).resolves.toBe(0);

    expect(mockCtx.audit.list).toHaveBeenCalledWith({
      actorId: undefined,
      entityType: undefined,
      entityId: undefined,
      action: undefined,
      from: undefined,
      to: undefined,
      filters: [{ column: 'action', operator: 'eq', value: 'form.create', combine: 'and' }],
      sorts: [{ column: 'occurredAt', ascending: false }],
      limit: 101,
      offset: 0,
    });
    expect(mockCtx.close).toHaveBeenCalledTimes(1);
  });

  describe('audit list pages', () => {
    const events = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `e${i}`, occurredAt: '2026-06-16T10:00:00.000Z', actorName: 'system', action: 'a', entityType: 't', entityId: `x${i}` }));
    let errSpy: ReturnType<typeof vi.fn>;
    beforeEach(() => { errSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true) as unknown as ReturnType<typeof vi.fn>; });
    afterEach(() => { errSpy.mockRestore(); });
    const stderr = (): string => errSpy.mock.calls.map((c) => c[0]).join('');
    const listed = (): unknown[] => JSON.parse(writeSpy.mock.calls.map((c) => c[0]).join(''));

    it('says on stderr that there are more entries, and keeps the JSON to the page', async () => {
      mockCtx.audit.list.mockResolvedValueOnce(events(101));
      await expect(runAuditList({ json: true })).resolves.toBe(0);
      expect(listed()).toHaveLength(100);
      expect(stderr()).toContain('Only 100 entries are listed, and there are more');
      expect(stderr()).toContain('--offset 100');
    });

    it('says nothing when the page holds every entry', async () => {
      mockCtx.audit.list.mockResolvedValueOnce(events(100));
      await expect(runAuditList({ json: true })).resolves.toBe(0);
      expect(listed()).toHaveLength(100);
      expect(stderr()).toBe('');
    });

    it('passes --limit and --offset on and names the next page', async () => {
      mockCtx.audit.list.mockResolvedValueOnce(events(6));
      await expect(runAuditList({ limit: '5', offset: '10', json: true })).resolves.toBe(0);
      expect(mockCtx.audit.list).toHaveBeenCalledWith(expect.objectContaining({ limit: 6, offset: 10 }));
      expect(listed()).toHaveLength(5);
      expect(stderr()).toContain('--offset 15');
    });

    it.each([{ limit: '0' }, { limit: '1001' }, { limit: 'ten' }, { limit: '' }, { offset: '-1' }, { offset: '1.5' }])('refuses %o before opening anything', async (page) => {
      await expect(runAuditList({ ...page, json: false })).resolves.toBe(1);
      expect(mockCtx.audit.list).not.toHaveBeenCalled();
      expect(stderr()).toContain('must be a whole number');
    });
  });

  // Confirms the declared behaviour the test above (and the pre-existing empty-options test)
  // both depend on: an empty --where/--sort must resolve to `undefined`, not `[]`, on the call
  // to ctx.audit.list. `toHaveBeenCalledWith` uses toEqual semantics, which treat a key with an
  // `undefined` value as equivalent to the key being absent, but does NOT treat `[]` that way —
  // so if audit.ts ever passed the raw (always-array) parseTableQuery output straight through,
  // this would go red where the untouched pre-existing test above would not.
  it('empty --where/--sort resolve to undefined filters/sorts, not empty arrays', async () => {
    mockCtx.audit.list.mockResolvedValueOnce([]);

    await runAuditList({ json: false });

    const call = mockCtx.audit.list.mock.calls[0]![0] as { filters?: unknown; sorts?: unknown };
    expect(call.filters).toBeUndefined();
    expect(call.sorts).toBeUndefined();
  });

  it('lists forms as tab-separated rows', async () => {
    mockCtx.forms.list.mockResolvedValueOnce([
      {
        id: 'form-1',
        name: 'Specimen intake',
        versionLabel: 'v1',
        status: 'published',
        active: true,
        fhirResourceType: 'Observation',
        fieldCount: 4,
        updatedAt: '2026-06-16T10:00:00.000Z',
      },
    ]);

    await expect(runFormsList({ json: false })).resolves.toBe(0);

    expect(mockCtx.forms.list).toHaveBeenCalledTimes(1);
    expect(writeSpy).toHaveBeenCalledWith('form-1\tSpecimen intake\tpublished\tactive\tObservation\t4\tv1\n');
    expect(mockCtx.close).toHaveBeenCalledTimes(1);
  });
});
