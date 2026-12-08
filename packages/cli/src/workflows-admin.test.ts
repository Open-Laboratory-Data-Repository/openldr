import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// `openldr workflows list, export, import, copy, delete, reset, run, runs and set-secret`. The
// workflow-admin functions are the real ones the routes call, with the real secret seal and run
// engine; the stores are in-memory fakes. These pin what each command reads, refuses, writes,
// audits and prints, and that a secret never reaches the output or the audit row.

const mocks = vi.hoisted(() => ({ audit: vi.fn(), opened: 0, ctx: null as unknown as ReturnType<typeof makeCtx> }));

type Wf = { id: string; name: string; description: string | null; enabled: boolean; createdBy: string | null; definition: { nodes: Array<Record<string, any>>; edges: unknown[] }; version?: number };

function makeCtx() {
  const workflows = new Map<string, Wf>();
  const secrets = new Map<string, { workflowId: string; plaintext: string }>();
  const runs: Array<Record<string, any>> = [];
  let n = 0;
  return {
    workflows, secrets, runs,
    cfg: { SECRETS_ENCRYPTION_KEY: 'k', WORKFLOW_CODE_TIMEOUT_MS: 1000, WORKFLOW_CODE_MEMORY_MB: 32, WORKFLOW_CODE_ENABLED: false, WORKFLOW_LOOP_MAX_ITEMS: 100 },
    logger: { warn: () => {}, info: () => {}, error: () => {} },
    close: async () => {},
    workflowsApi: {
      store: {
        async list() { return [...workflows.values()]; },
        async get(id: string) { return workflows.get(id) ?? null; },
        async create(w: Wf) { const row = { ...structuredClone(w), version: 1 }; workflows.set(w.id, row); return row; },
        async update(id: string, w: Wf, opts: { expectedVersion?: number }) {
          const cur = workflows.get(id);
          if (!cur) throw new Error('not found');
          if (opts.expectedVersion !== undefined && opts.expectedVersion !== cur.version) throw new Error('changed');
          const row = { ...structuredClone(w), id, version: (cur.version ?? 1) + 1 };
          workflows.set(id, row);
          return row;
        },
        async remove(id: string) { workflows.delete(id); },
        async findByWebhookPath() { return []; },
      },
      secretStore: {
        async put(workflowId: string, plaintext: string) { const id = `wsec_${++n}`; secrets.set(id, { workflowId, plaintext }); return id; },
        async resolve(id: string) { const s = secrets.get(id); if (!s) throw new Error('secret not found'); return s.plaintext; },
        async deleteIds(_w: string, ids: string[]) { for (const id of ids) secrets.delete(id); },
        async deleteExcept(w: string, keep: string[]) { for (const [id, s] of secrets) if (s.workflowId === w && !keep.includes(id)) secrets.delete(id); },
        async deleteForWorkflow(w: string) { for (const [id, s] of secrets) if (s.workflowId === w) secrets.delete(id); },
      },
      schedules: { async removeForWorkflow() {}, async upsert() {}, async armDue() {} },
      runs: {
        async record(r: Record<string, any>) { runs.push(r); },
        async list(id: string, o: { limit: number; offset: number }) { return runs.filter((r) => r.workflowId === id).slice(o.offset, o.offset + o.limit); },
        async get(id: string) { return runs.find((r) => r.id === id); },
      },
      services: {},
    },
  };
}

vi.mock('@openldr/bootstrap', async () => {
  const admin = await vi.importActual<typeof import('../../bootstrap/src/workflow-admin')>('../../bootstrap/src/workflow-admin');
  const dup = await vi.importActual<typeof import('../../bootstrap/src/workflow-duplicate')>('../../bootstrap/src/workflow-duplicate');
  const imp = await vi.importActual<typeof import('../../workflows/src/workflow-import')>('../../workflows/src/workflow-import');
  return {
    ...admin,
    newWorkflowId: dup.newWorkflowId,
    workflowCreateFromImport: imp.workflowCreateFromImport,
    droppedSecretKinds: imp.droppedSecretKinds,
    workflowImportWithoutSecrets: imp.workflowImportWithoutSecrets,
    recordAuditEvent: mocks.audit,
    createAppContext: async () => {
      mocks.opened++;
      const c = mocks.ctx;
      return { cfg: c.cfg, logger: c.logger, workflows: c.workflowsApi, close: c.close };
    },
  };
});
vi.mock('@openldr/config', () => ({ loadConfig: () => ({}) }));

import {
  runWorkflowsCopy, runWorkflowsDelete, runWorkflowsExport, runWorkflowsImport, runWorkflowsList, runWorkflowsReset,
  runWorkflowsRun, runWorkflowsRunsList, runWorkflowsRunsShow, runWorkflowsSetSecret, RESTART_NOTE,
} from './workflows-admin';

const out = () => vi.mocked(process.stdout.write).mock.calls.map((c) => String(c[0])).join('');
const err = () => vi.mocked(process.stderr.write).mock.calls.map((c) => String(c[0])).join('');
const dir = () => mkdtempSync(path.join(os.tmpdir(), 'workflows-admin-'));
const OPTS = { json: false };
const SECRET = 'plain-sender-token-123';

const hook = (id: string, secret?: unknown) => ({ id, type: 'trigger', position: { x: 0, y: 0 }, data: { triggerType: 'webhook', path: `p-${id}`, ...(secret === undefined ? {} : { secret }) } });

/** A stored workflow whose webhook secret is sealed, as every save leaves it. */
async function seed(id: string, extra: Partial<Wf> = {}, nodes = [hook('t1', SECRET)]) {
  const c = mocks.ctx;
  const sealedNodes = await Promise.all(nodes.map(async (n) => {
    const s = (n.data as { secret?: unknown }).secret;
    return typeof s === 'string' ? { ...n, data: { ...n.data, secret: { secretRef: await c.workflowsApi.secretStore.put(id, s) } } } : n;
  }));
  await c.workflowsApi.store.create({ id, name: 'Orders in', description: null, enabled: true, createdBy: null, definition: { nodes: sealedNodes, edges: [] }, ...extra });
}

const auditText = () => JSON.stringify(mocks.audit.mock.calls);

describe('workflows admin commands', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.ctx = makeCtx();
    mocks.opened = 0;
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  it('list shows each workflow and its state, marks a system workflow, and hides a plaintext secret', async () => {
    await seed('wf-a');
    await mocks.ctx.workflowsApi.store.create({ id: 'wf-ingest', name: 'Ingest', description: null, enabled: false, createdBy: null, definition: { nodes: [hook('t9', 'legacy-plain')], edges: [] } });
    expect(await runWorkflowsList(OPTS)).toBe(0);
    expect(out()).toContain('wf-a\tenabled\tOrders in');
    expect(out()).toContain('wf-ingest\tdisabled\tsystem\tIngest');
    vi.mocked(process.stdout.write).mockClear();
    expect(await runWorkflowsList({ json: true })).toBe(0);
    expect(out()).not.toContain('legacy-plain');
  });

  it('export leaves every secret out, names the fields, and refuses an unknown workflow', async () => {
    await seed('wf-a');
    const file = path.join(dir(), 'w.json');
    expect(await runWorkflowsExport('wf-a', { json: false, out: file })).toBe(0);
    const written = JSON.parse(readFileSync(file, 'utf8'));
    expect(written).toMatchObject({ name: 'Orders in', enabled: true });
    expect(written.definition.nodes[0].data.secret).toBeUndefined();
    expect(JSON.stringify(written)).not.toContain('wsec_');
    expect(out()).toContain('left out 1 secret field(s): t1.data.secret');
    expect(await runWorkflowsExport('nope', { json: false, out: file })).toBe(1);
    expect(err()).toContain('workflows export refused: unknown workflow: nope');
  });

  it('import adds the exported file as a new workflow, seals a plaintext secret, and audits workflow.create', async () => {
    const file = path.join(dir(), 'w.json');
    writeFileSync(file, JSON.stringify({ name: 'From file', definition: { nodes: [hook('t1', SECRET)], edges: [] } }));
    expect(await runWorkflowsImport(file, OPTS)).toBe(0);
    const created = [...mocks.ctx.workflows.values()][0]!;
    expect(created).toMatchObject({ name: 'From file', enabled: true });
    expect(created.definition.nodes[0]!.data.secret).toEqual({ secretRef: expect.stringMatching(/^wsec_/) });
    expect(mocks.audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ actorType: 'cli' }), expect.objectContaining({ action: 'workflow.create', entityId: created.id }));
    expect(out()).toContain(RESTART_NOTE);
    expect(out() + auditText()).not.toContain(SECRET);
  });

  it('import drops a sealed secret that names another workflow and says so', async () => {
    const file = path.join(dir(), 'w.json');
    writeFileSync(file, JSON.stringify({ name: 'Studio export', definition: { nodes: [hook('t1', { secretRef: 'wsec_other' })], edges: [] } }));
    expect(await runWorkflowsImport(file, OPTS)).toBe(0);
    const created = [...mocks.ctx.workflows.values()][0]!;
    expect(created.definition.nodes[0]!.data.secret).toBeUndefined();
    expect(created.enabled).toBe(false);
    expect(out()).toContain('left out the webhook secret saved in another workflow (t1.data.secret), so it was imported disabled');
  });

  it('import refuses bad JSON and a file with no name or definition, without opening the app', async () => {
    const d = dir();
    writeFileSync(path.join(d, 'bad.json'), '{ nope');
    writeFileSync(path.join(d, 'thin.json'), JSON.stringify({ name: 'Thin' }));
    expect(await runWorkflowsImport(path.join(d, 'bad.json'), OPTS)).toBe(1);
    expect(err()).toContain('is not valid JSON');
    expect(await runWorkflowsImport(path.join(d, 'thin.json'), OPTS)).toBe(1);
    expect(err()).toContain('needs a "name" and a "definition"');
    expect(mocks.opened).toBe(0);
  });

  it('copy makes a disabled copy with its own secret and audits workflow.duplicate', async () => {
    await seed('wf-a');
    expect(await runWorkflowsCopy('wf-a', OPTS)).toBe(0);
    const copy = [...mocks.ctx.workflows.values()].find((w) => w.id !== 'wf-a')!;
    expect(copy.enabled).toBe(false);
    const ref = copy.definition.nodes[0]!.data.secret as { secretRef: string };
    expect(mocks.ctx.secrets.get(ref.secretRef)?.workflowId).toBe(copy.id);
    expect(mocks.audit).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ action: 'workflow.duplicate', entityId: copy.id, metadata: { sourceId: 'wf-a' } }));
    expect(out()).toContain('The copy is disabled');
  });

  it('delete refuses without --force before opening the app, refuses a system workflow, and removes the secrets', async () => {
    await seed('wf-a');
    expect(await runWorkflowsDelete('wf-a', { json: false, force: false })).toBe(1);
    expect(err()).toContain('re-run with --force');
    expect(mocks.opened).toBe(0);
    expect(await runWorkflowsDelete('wf-ingest', { json: false, force: true })).toBe(1);
    expect(err()).toContain('is a system workflow and cannot be deleted');
    expect(await runWorkflowsDelete('wf-a', { json: false, force: true })).toBe(0);
    expect(mocks.ctx.workflows.has('wf-a')).toBe(false);
    expect([...mocks.ctx.secrets.values()].some((s) => s.workflowId === 'wf-a')).toBe(false);
    expect(mocks.audit).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ action: 'workflow.delete', entityId: 'wf-a', after: null }));
  });

  it('delete masks a plaintext secret from an old graph in the audit row', async () => {
    await mocks.ctx.workflowsApi.store.create({ id: 'wf-old', name: 'Old', description: null, enabled: true, createdBy: null, definition: { nodes: [hook('t1', 'legacy-plain-555')], edges: [] } });
    expect(await runWorkflowsDelete('wf-old', { json: false, force: true })).toBe(0);
    expect(mocks.audit).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ action: 'workflow.delete', entityId: 'wf-old' }));
    expect(auditText()).not.toContain('legacy-plain-555');
  });

  it('reset refuses without --force, refuses a workflow that is not a system one, and warns when a new secret is in force', async () => {
    expect(await runWorkflowsReset('wf-ingest', { json: false, force: false })).toBe(1);
    expect(mocks.opened).toBe(0);
    await seed('wf-a');
    expect(await runWorkflowsReset('wf-a', { json: false, force: true })).toBe(1);
    expect(err()).toContain("'wf-a' is not a system workflow");
    // A gutted graph with no secret to keep: reset mints one, seals it, and says senders are refused.
    await mocks.ctx.workflowsApi.store.create({ id: 'wf-ingest', name: 'Ingest', description: null, enabled: true, createdBy: null, definition: { nodes: [], edges: [] } });
    expect(await runWorkflowsReset('wf-ingest', { json: false, force: true })).toBe(0);
    expect(out()).toContain('WARNING: wf-ingest had no webhook secret to keep');
    const stored = mocks.ctx.workflows.get('wf-ingest')!;
    const trigger = stored.definition.nodes.find((n) => n.data?.templateId === 'webhook-trigger');
    expect(trigger?.data.secret).toEqual({ secretRef: expect.any(String) });
    expect(mocks.audit).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ action: 'workflow.reset', metadata: { secretPreserved: false } }));
  });

  it('run records a manual run with the input file, prints its id, and audits workflow.run', async () => {
    await seed('wf-a', { enabled: false });
    const input = path.join(dir(), 'in.json');
    writeFileSync(input, JSON.stringify({ hello: 'world' }));
    expect(await runWorkflowsRun('wf-a', { json: false, input })).toBe(0);
    const run = mocks.ctx.runs[0]!;
    expect(run).toMatchObject({ workflowId: 'wf-a', triggerSource: 'manual', status: 'completed' });
    expect(out()).toContain(`run ${run.id} completed`);
    expect(mocks.audit).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ action: 'workflow.run', entityId: 'wf-a', metadata: { runId: run.id, status: 'completed' } }));
  });

  it('run keeps a completed outcome and exit 0 when only saving the run history fails, and says not to repeat it', async () => {
    await seed('wf-a');
    mocks.ctx.workflowsApi.runs.record = async () => { throw new Error('connect ECONNREFUSED postgres://ops:hist-pw-9@db:5432/openldr'); };
    expect(await runWorkflowsRun('wf-a', OPTS)).toBe(0);
    expect(out()).toMatch(/run \S+ completed/);
    expect(err()).toContain('the run finished but was not saved to run history');
    expect(err()).toContain('Do not run it again');
    expect(err()).not.toContain('hist-pw-9');
    expect(err()).not.toContain('runs show');
  });

  it('runs list and runs show redact a driver error saved with a run', async () => {
    const dsn = 'connect failed: postgres://ops:run-pw-7@db:5432/openldr';
    mocks.ctx.runs.push({ id: 'r1', workflowId: 'wf-a', status: 'failed', triggerSource: 'manual', startedAt: '2026-12-08T00:00:00Z', error: dsn,
      result: { status: 'failed', results: [{ nodeId: 'n1', type: 'action', status: 'error', error: dsn, durationMs: 1 }] } });
    expect(await runWorkflowsRunsList('wf-a', OPTS)).toBe(0);
    expect(await runWorkflowsRunsShow('r1', OPTS)).toBe(0);
    expect(out()).toContain('r1\tfailed');
    expect(out()).not.toContain('run-pw-7');
  });

  it('run refuses an unreadable input file before opening the app, and an unknown workflow after', async () => {
    expect(await runWorkflowsRun('wf-a', { json: false, input: path.join(dir(), 'missing.json') })).toBe(1);
    expect(err()).toContain('cannot read');
    expect(mocks.opened).toBe(0);
    expect(await runWorkflowsRun('nope', OPTS)).toBe(1);
    expect(err()).toContain('unknown workflow: nope');
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it('runs list keeps the page to 1 to 100, and runs show prints a run or refuses an unknown one', async () => {
    expect(await runWorkflowsRunsList('wf-a', { json: false, limit: '500' })).toBe(1);
    expect(err()).toContain('limit must be 1 to 100');
    expect(mocks.opened).toBe(0);
    mocks.ctx.runs.push({ id: 'r1', workflowId: 'wf-a', status: 'completed', triggerSource: 'manual', startedAt: new Date('2026-12-08T00:00:00Z'), error: null });
    expect(await runWorkflowsRunsList('wf-a', OPTS)).toBe(0);
    expect(out()).toContain('r1\tcompleted\tmanual\t2026-12-08T00:00:00.000Z');
    expect(await runWorkflowsRunsShow('r1', OPTS)).toBe(0);
    expect(await runWorkflowsRunsShow('r9', OPTS)).toBe(1);
    expect(err()).toContain('unknown run: r9');
  });

  it('set-secret refuses without --force, replaces the sealed secret, and never prints or audits it', async () => {
    await seed('wf-a');
    const oldRef = (mocks.ctx.workflows.get('wf-a')!.definition.nodes[0]!.data.secret as { secretRef: string }).secretRef;
    const file = path.join(dir(), 'secret.txt');
    writeFileSync(file, 'new-sender-token-456\n');
    expect(await runWorkflowsSetSecret('wf-a', file, { json: false, force: false })).toBe(1);
    expect(err()).toContain('re-run with --force');
    expect(mocks.opened).toBe(0);
    expect(await runWorkflowsSetSecret('wf-a', file, { json: false, force: true })).toBe(0);
    const ref = (mocks.ctx.workflows.get('wf-a')!.definition.nodes[0]!.data.secret as { secretRef: string }).secretRef;
    expect(ref).not.toBe(oldRef);
    // The editor's trailing newline is not part of the secret, and the old row is gone.
    expect(mocks.ctx.secrets.get(ref)?.plaintext).toBe('new-sender-token-456');
    expect(mocks.ctx.secrets.has(oldRef)).toBe(false);
    expect(mocks.audit).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ action: 'workflow.secret.set', entityId: 'wf-a', metadata: { nodeId: 't1' } }));
    expect(out() + err() + auditText()).not.toContain('new-sender-token-456');
  });

  it('set-secret needs --node when a workflow has two webhook triggers, and refuses an empty file', async () => {
    await seed('wf-a', {}, [hook('t1', SECRET), hook('t2', 'other-token')]);
    const d = dir();
    writeFileSync(path.join(d, 's.txt'), 'abc');
    writeFileSync(path.join(d, 'empty.txt'), '\n');
    expect(await runWorkflowsSetSecret('wf-a', path.join(d, 'empty.txt'), { json: false, force: true })).toBe(1);
    expect(err()).toContain('is empty');
    expect(await runWorkflowsSetSecret('wf-a', path.join(d, 's.txt'), { json: false, force: true })).toBe(1);
    expect(err()).toContain('more than one webhook trigger; name one with --node (t1, t2)');
    expect(await runWorkflowsSetSecret('wf-a', path.join(d, 's.txt'), { json: false, force: true, node: 't2' })).toBe(0);
    const nodes = mocks.ctx.workflows.get('wf-a')!.definition.nodes;
    expect(mocks.ctx.secrets.get((nodes[1]!.data.secret as { secretRef: string }).secretRef)?.plaintext).toBe('abc');
    expect(mocks.ctx.secrets.get((nodes[0]!.data.secret as { secretRef: string }).secretRef)?.plaintext).toBe(SECRET);
  });
});
