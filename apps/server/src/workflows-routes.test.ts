import { describe, it, expect, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import Fastify from 'fastify';
import { ConfigError } from '@openldr/core';
import { createWorkflowSecretStore } from '@openldr/db';
import { makeMigratedDb } from '@openldr/db/testing';
import { createSharedWebhookResolver, createWorkflowStore, WebhookPathClaimedError } from '@openldr/workflows';
import { seededStarterPacks } from '@openldr/forms';
import { createMapToFhirApi } from '@openldr/bootstrap';
import { registerWorkflowRoutes } from './workflows-routes';
import { registerErrorHandler } from './error-handler';

describe('shared webhook lookup', () => {
  it('awaits current credentials before authenticating the request', async () => {
    const ctx = fakeCtx();
    ctx.workflows.webhooks.resolve = (async () => ({ workflowId: 'current', secret: 'current-token' })) as any;
    const app = Fastify();
    registerWorkflowRoutes(app, ctx as any);
    try {
      const res = await app.inject({ method: 'POST', url: '/api/workflows/hooks/current', headers: { 'x-webhook-token': 'current-token' }, payload: {} });
      expect(res.statusCode).toBe(200);
      expect(ctx.__extras.runAndRecordCalls).toHaveLength(1);
    } finally { await app.close(); }
  });

  it('refuses execution with a generic retryable response when lookup fails', async () => {
    const ctx = fakeCtx();
    ctx.workflows.webhooks.resolve = () => { throw new Error('database unavailable with private detail'); };
    const app = Fastify();
    registerWorkflowRoutes(app, ctx as any);
    try {
      const res = await app.inject({ method: 'POST', url: '/api/workflows/hooks/current', headers: { 'x-webhook-token': 'old-token' }, payload: {} });
      expect(res.statusCode).toBe(503);
      expect(res.json()).toEqual({ error: 'webhook configuration unavailable' });
      expect(ctx.__extras.runAndRecordCalls).toHaveLength(0);
    } finally { await app.close(); }
  });
});

// Lightweight in-memory secret store for the legacy (non-secret) route tests. Mirrors
// createWorkflowSecretStore semantics incl. the fail-closed ConfigError when no key is set.
// The SEC-06 extraction tests below swap this for a REAL pg-mem-backed store.
function fakeSecretStore() {
  const rows = new Map<string, { workflowId: string; value: string }>();
  let n = 0;
  return {
    rows,
    put: async (workflowId: string, plaintext: string, key: string | undefined) => {
      if (!key) throw new ConfigError('SECRETS_ENCRYPTION_KEY is required to store workflow secrets but is not set');
      const id = `wsec_fake_${n++}`;
      rows.set(id, { workflowId, value: plaintext });
      return id;
    },
    resolve: async (id: string, key: string | undefined) => {
      if (!key) throw new ConfigError('SECRETS_ENCRYPTION_KEY is required');
      const r = rows.get(id);
      if (!r) throw new Error(`workflow secret not found: ${id}`);
      return r.value;
    },
    deleteForWorkflow: async (workflowId: string) => { for (const [k, v] of rows) if (v.workflowId === workflowId) rows.delete(k); },
    deleteExcept: async (workflowId: string, keepIds: string[]) => {
      for (const [k, v] of rows) if (v.workflowId === workflowId && !keepIds.includes(k)) rows.delete(k);
    },
    deleteIds: async (workflowId: string, ids: string[]) => {
      for (const [k, v] of rows) if (v.workflowId === workflowId && ids.includes(k)) rows.delete(k);
    },
  };
}

// In-memory fakes for the trigger registries widened onto ctx.workflows (runs/schedules/webhooks/runner).
function fakeWorkflowExtras() {
  const runRecords: any[] = [];
  const scheduleRows: any[] = [];
  // The durable queue a schedule's run is put on, in the same step as its stored time.
  const queue = { published: [] as any[], failing: false };
  const webhookEntries = new Map<string, { workflowId: string; secret: string | null }>();
  const norm = (p: string) => p.replace(/^\/+/, '').replace(/\/+$/, '');
  let ingestIds: string[] = [];
  let eventIds: string[] = [];
  const runAndRecordCalls: any[] = [];
  return {
    runRecords, scheduleRows, webhookEntries, runAndRecordCalls, queue,
    getIngestIds: () => ingestIds,
    getEventIds: () => eventIds,
    runs: {
      record: async (r: any) => { runRecords.push(r); },
      list: async (id: string) => runRecords.filter((r) => r.workflowId === id),
      get: async (runId: string) => runRecords.find((r) => r.id === runId),
    },
    schedules: {
      upsert: async (s: any) => {
        const i = scheduleRows.findIndex((x) => x.workflowId === s.workflowId && x.nodeId === s.nodeId);
        if (i >= 0) scheduleRows[i] = s; else scheduleRows.push(s);
      },
      removeForWorkflow: async (workflowId: string) => {
        for (let i = scheduleRows.length - 1; i >= 0; i--) if (scheduleRows[i].workflowId === workflowId) scheduleRows.splice(i, 1);
      },
      list: async () => scheduleRows as any[],
      get: async (workflowId: string, nodeId: string) => scheduleRows.find((x) => x.workflowId === workflowId && x.nodeId === nodeId),
      // As the real store: one step that stores the time and queues the run.
      armDue: async (workflowId: string, nodeId: string, dueAt: string, event: any) => {
        const r = scheduleRows.find((x) => x.workflowId === workflowId && x.nodeId === nodeId);
        if (!r) return false;
        if (queue.failing) throw new Error('queue is away');
        r.nextDueAt = dueAt; queue.published.push({ ...event, availableAt: new Date(dueAt) }); return true;
      },
    },
    webhooks: {
      register: (path: string, entry: any) => { webhookEntries.set(norm(path), entry); },
      resolve: (path: string) => webhookEntries.get(norm(path)),
      clear: (workflowId: string) => { for (const [k, v] of webhookEntries) if (v.workflowId === workflowId) webhookEntries.delete(k); },
      sync: () => {},
      list: () => Array.from(webhookEntries.entries()).map(([path, e]) => ({ path, workflowId: e.workflowId })),
    },
    runner: {
      setIngestWorkflowIds: (ids: string[]) => { ingestIds = ids; },
      setEventWorkflowIds: (ids: string[]) => { eventIds = ids; },
      // Returns a realistic outcome: the hook route now reports the RUN's result (a failed run
      // answers 500, an absent/disabled workflow 409), so a double that returned undefined would
      // make every webhook test look like "workflow not enabled".
      runAndRecord: async (workflowId: string, source: string, input: unknown, files?: unknown) => {
        runAndRecordCalls.push({ workflowId, source, input, files });
        return { runId: `run-${runAndRecordCalls.length}`, correlationId: null, status: 'completed' as const, error: null };
      },
      registerRunner: async () => {},
      reconcile: async () => {},
    },
    datasets: {
      list: async () => [],
      getByName: async () => undefined,
    },
    listeners: {
      reconcile: async () => {},
      stopAll: async () => {},
    },
  };
}

function fakeCtx() {
  const data: any[] = [];
  const auditEvents: any[] = [];
  const extras = fakeWorkflowExtras();
  const secretStore = fakeSecretStore();
  return {
    scheduleQueue: extras.queue,
    workflows: {
      store: {
        list: async () => data as any[],
        get: async (id: string) => data.find((d) => d.id === id) as any,
        create: async (w: any) => { data.push(w); return w; },
        update: async (id: string, w: any) => { const i = data.findIndex((x) => x.id === id); if (i >= 0) data[i] = w; return w; },
        remove: async (id: string) => { const i = data.findIndex((x) => x.id === id); if (i >= 0) data.splice(i, 1); },
        // As the real store: enabled workflows with a webhook node on that path.
        findByWebhookPath: async (path: string) => data.filter((d) => d.enabled && (d.definition?.nodes ?? []).some((n: any) =>
          (n.type === 'webhook' || n.data?.triggerType === 'webhook') && String(n.data?.path ?? '').replace(/^\/+|\/+$/g, '') === path)),
      },
      runs: extras.runs,
      schedules: extras.schedules,
      webhooks: extras.webhooks,
      runner: extras.runner,
      // Receipt service double completes immediately; worker durability has separate tests.
      receipts: {
        accept: async ({workflowId,input,files}: any) => {
          const outcome = await extras.runner.runAndRecord(workflowId, 'webhook', input, files);
          if (!outcome) throw Object.assign(new Error('disabled'), {name:'WebhookAcceptanceError'});
          return {created:true,receipt:{id:'request-1',workflowId,status:outcome.status,runId:outcome.runId,outcome}};
        },
        get: async () => undefined,
        list: async () => [],
      },
      services: undefined,
      datasets: extras.datasets,
      listeners: extras.listeners,
      secretStore,
    },
    blob: { put: vi.fn().mockResolvedValue(undefined), get: async () => Buffer.from('artifact-bytes') },
    // dhis2-sink mappings for the workflow dhis2-push picker. Empty by default; tests override.
    pluginData: { list: async () => [] },
    plugins: { list: async () => [] as any[] },
    forms: { listPublished: async () => [] as any[] },
    cfg: { WORKFLOW_CODE_TIMEOUT_MS: 5000, WORKFLOW_CODE_MEMORY_MB: 128, WORKFLOW_CODE_ENABLED: true, WORKFLOW_FILE_MAX_BYTES: 52_428_800, SECRETS_ENCRYPTION_KEY: randomBytes(32).toString('base64') },
    audit: { record: async (e: unknown) => { auditEvents.push(e); return e; } },
    logger: { error() {}, warn() {}, info() {} },
    __auditEvents: auditEvents,
    __extras: extras,
    __secretStore: secretStore,
  } as any;
}

const MANAGER_USER = { id: 'u1', username: 'manager', displayName: null, roles: ['lab_manager'], capabilities: ['workflows.view', 'workflows.edit', 'workflows.run', 'workflows.manage_secrets'] };
const TECHNICIAN_USER = { id: 'u2', username: 'tech', displayName: null, roles: ['lab_technician'], capabilities: [] };

const SAMPLE_WORKFLOW = {
  id: 'wf1',
  name: 'Test Workflow',
  description: null,
  definition: { nodes: [], edges: [] },
  enabled: true,
  createdBy: null,
};

// A workflow whose definition embeds secrets (webhook secret + HTTP auth header).
const SECRET_WORKFLOW = {
  id: 'wf-secret',
  name: 'Secret Workflow',
  description: null,
  definition: {
    nodes: [
      { id: 't1', type: 'trigger', data: { triggerType: 'webhook', path: 'hook', secret: 'sup3r-secret' } },
      { id: 'h1', type: 'action', data: { action: 'http-request', config: { url: 'https://x', headers: { Authorization: 'Bearer tok', 'X-Keep': 'yes' } } } },
    ],
    edges: [],
  },
  enabled: true,
  createdBy: null,
};

describe('workflow routes', () => {
  it('POST /api/workflows as lab_manager → 200 and returns the created workflow', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({
      method: 'POST',
      url: '/api/workflows',
      payload: SAMPLE_WORKFLOW,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.id).toBe('wf1');
    expect(body.name).toBe('Test Workflow');
  });

  it('POST /api/workflows refuses a stored secret of another workflow and stores nothing', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);

    const node = { id: 't1', type: 'webhook', position: { x: 0, y: 0 }, data: { path: 'copied', secret: { secretRef: 'wsec_other' } } };
    const res = await app.inject({ method: 'POST', url: '/api/workflows', payload: { ...SAMPLE_WORKFLOW, definition: { nodes: [node], edges: [] } } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('a new workflow cannot use a stored secret of another workflow; set its secrets again');
    expect((await app.inject({ method: 'GET', url: '/api/workflows' })).json()).toEqual([]);
  });

  // One zod copy for the whole server: a schema from @openldr/workflows must raise the ZodError
  // workflowErrorResult checks for, or a bad body becomes a 500 with the raw issue list.
  it('POST /api/workflows with a body that fails the schema → 400 invalid payload', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    registerWorkflowRoutes(app, fakeCtx());
    const res = await app.inject({ method: 'POST', url: '/api/workflows', payload: { name: 'no id' } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'invalid payload' });
  });

  it('GET /api/workflows → 200 and array length 1 after create', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);

    await app.inject({ method: 'POST', url: '/api/workflows', payload: SAMPLE_WORKFLOW });
    const res = await app.inject({ method: 'GET', url: '/api/workflows' });
    expect(res.statusCode).toBe(200);
    expect(res.json().length).toBe(1);
  });

  it('GET /api/workflows/:id with missing id → 404', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({ method: 'GET', url: '/api/workflows/does-not-exist' });
    expect(res.statusCode).toBe(404);
  });

  it('POST /api/workflows as lab_technician → 403', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = TECHNICIAN_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({
      method: 'POST',
      url: '/api/workflows',
      payload: SAMPLE_WORKFLOW,
    });
    expect(res.statusCode).toBe(403);
  });

  it('POST /api/workflows/:id/execute-stream for trigger→log graph → SSE contains node:start and workflow:done', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });

    // Stub ctx with a workflow that has a trigger node → log action node
    const workflowWithGraph = {
      id: 'wf-run',
      name: 'Run Test',
      description: null,
      definition: {
        nodes: [
          { id: 't1', type: 'trigger', data: { triggerType: 'manual' } },
          { id: 'l1', type: 'action', data: { action: 'log', message: 'hello' } },
        ],
        edges: [
          { id: 'e1', source: 't1', target: 'l1' },
        ],
      },
      enabled: true,
      createdBy: null,
    };

    const auditEvents: unknown[] = [];
    const extras = fakeWorkflowExtras();
    const ctx = {
      workflows: {
        store: {
          list: async () => [],
          get: async (id: string) => id === 'wf-run' ? workflowWithGraph : undefined,
          create: async (w: unknown) => w,
          update: async (_id: string, w: unknown) => w,
          remove: async () => {},
          findByWebhookPath: async () => [],
        },
        runs: extras.runs,
        schedules: extras.schedules,
        webhooks: extras.webhooks,
        runner: extras.runner,
      // Receipt service double completes immediately; worker durability has separate tests.
      receipts: {
        accept: async ({workflowId,input,files}: any) => {
          const outcome = await extras.runner.runAndRecord(workflowId, 'webhook', input, files);
          if (!outcome) throw Object.assign(new Error('disabled'), {name:'WebhookAcceptanceError'});
          return {created:true,receipt:{id:'request-1',workflowId,status:outcome.status,runId:outcome.runId,outcome}};
        },
        get: async () => undefined,
        list: async () => [],
      },
        services: undefined,
        datasets: extras.datasets,
      },
      cfg: { WORKFLOW_CODE_TIMEOUT_MS: 5000, WORKFLOW_CODE_MEMORY_MB: 128, WORKFLOW_CODE_ENABLED: true },
      audit: { record: async (e: unknown) => { auditEvents.push(e); return e; } },
      logger: { error() {}, warn() {}, info() {} },
    } as any;

    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({
      method: 'POST',
      url: '/api/workflows/wf-run/execute-stream',
      payload: { input: { triggered: true } },
    });

    // The SSE body contains data: frames with JSON events
    expect(res.payload).toContain('"type":"node:start"');
    expect(res.payload).toContain('"type":"workflow:done"');
    // A manual run was recorded.
    expect(extras.runRecords.length).toBe(1);
    expect(extras.runRecords[0].triggerSource).toBe('manual');
    expect(extras.runRecords[0].workflowId).toBe('wf-run');
  });

  it('GET /api/workflows/:id/runs after create → 200 and empty array', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);

    await app.inject({ method: 'POST', url: '/api/workflows', payload: SAMPLE_WORKFLOW });
    const res = await app.inject({ method: 'GET', url: '/api/workflows/wf1/runs' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
  });

  it('GET /api/workflows/runs/:runId for unknown id → 404', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({ method: 'GET', url: '/api/workflows/runs/nope' });
    expect(res.statusCode).toBe(404);
  });

  // --- dhis2-push mapping picker (sourced from the dhis2-sink plugin datastore) ---

  it('GET /api/workflows/dhis2-mappings as lab_manager → 200 and maps {id,name,connectorId}', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    ctx.pluginData = {
      list: async (pluginId: string, collection: string) => {
        expect(pluginId).toBe('dhis2-sink');
        expect(collection).toBe('mappings');
        return [
          { collection, key: 'm1', doc: { id: 'm1', name: 'AMR', definition: { connectorId: 'c1' } }, updatedAt: new Date(0) },
          { collection, key: 'm2', doc: { definition: {} }, updatedAt: new Date(0) }, // falls back to key, null connector
        ];
      },
    };
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({ method: 'GET', url: '/api/workflows/dhis2-mappings' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([
      { id: 'm1', name: 'AMR', connectorId: 'c1' },
      { id: 'm2', name: 'm2', connectorId: null },
    ]);
  });

  it('GET /api/workflows/dhis2-mappings as lab_technician → 403', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = TECHNICIAN_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({ method: 'GET', url: '/api/workflows/dhis2-mappings' });
    expect(res.statusCode).toBe(403);
  });

  it('GET /api/workflows/dhis2-mappings with no dhis2-sink mappings → 200 and empty array', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({ method: 'GET', url: '/api/workflows/dhis2-mappings' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
  });

  it('GET /api/workflows/datasets → 200 and empty array', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({ method: 'GET', url: '/api/workflows/datasets' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
  });

  it('GET /api/workflows/datasets/:name for unknown name → 404', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({ method: 'GET', url: '/api/workflows/datasets/nope' });
    expect(res.statusCode).toBe(404);
  });

  it('POST /api/workflows/hooks/:path with no registered path → 404', async () => {
    const app = Fastify();
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({ method: 'POST', url: '/api/workflows/hooks/unknown', payload: {} });
    expect(res.statusCode).toBe(404);
  });

  // REGRESSION: the hook used to answer 200 {ok:true} for EVERY authenticated request, including
  // runs that failed and stored nothing, and requests to a disabled workflow. A sender (the CDR
  // toolchain) therefore counted labs as "posted" while the warehouse stayed empty — silent data
  // loss. The status must reflect the RUN, not merely that the request was accepted.
  it('POST /api/workflows/hooks/:path reports a FAILED run as 500, not 200', async () => {
    const app = Fastify();
    const ctx = fakeCtx();
    ctx.workflows.runner.runAndRecord = async () => ({
      runId: 'run-x', correlationId: null, status: 'failed' as const, error: 'Switch rule "fhir" failed',
    });
    ctx.workflows.webhooks.register('hello', { workflowId: 'wf-hook', secret: 's3cret' });
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({
      method: 'POST', url: '/api/workflows/hooks/hello',
      headers: { 'x-webhook-token': 's3cret' }, payload: { name: 'a' },
    });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ ok: false, runId: 'run-x', status: 'failed', error: 'workflow execution failed; inspect the recorded run before resubmitting' });
  });

  // The default Ingest sends held rows to a Log (2026-11-20). The sender must still hear about them,
  // or a 200 would hide rows that were not stored.
  it('POST /api/workflows/hooks/:path says how many rows were held, and why, on a completed run', async () => {
    const app = Fastify();
    const ctx = fakeCtx();
    ctx.workflows.runner.runAndRecord = async () => ({
      runId: 'run-h', correlationId: null, status: 'completed' as const, error: null, nodeMeta: {},
      held: { count: 2, reasons: ['no mapping for this shape', 'not a row'] },
    });
    ctx.workflows.webhooks.register('hello', { workflowId: 'wf-hook', secret: 's3cret' });
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({
      method: 'POST', url: '/api/workflows/hooks/hello',
      headers: { 'x-webhook-token': 's3cret' }, payload: { name: 'a' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, runId: 'run-h', held: 2, heldReasons: ['no mapping for this shape', 'not a row'] });
    expect(res.json().message).toMatch(/2 item\(s\) were held and not stored/);
  });

  it('POST /api/workflows/hooks/:path reports a disabled/absent workflow as 409, not 200', async () => {
    const app = Fastify();
    const ctx = fakeCtx();
    // runAndRecord returns null when the workflow is missing or disabled: nothing ran.
    ctx.workflows.runner.runAndRecord = async () => null;
    ctx.workflows.webhooks.register('hello', { workflowId: 'wf-hook', secret: 's3cret' });
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({
      method: 'POST', url: '/api/workflows/hooks/hello',
      headers: { 'x-webhook-token': 's3cret' }, payload: { name: 'a' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ ok: false });
  });

  it('POST /api/workflows/hooks/:path enforces the secret (401 wrong token, 200 + run on correct)', async () => {
    const app = Fastify();
    const ctx = fakeCtx();
    ctx.workflows.webhooks.register('hello', { workflowId: 'wf-hook', secret: 's3cret' });
    registerWorkflowRoutes(app, ctx);

    const wrong = await app.inject({
      method: 'POST', url: '/api/workflows/hooks/hello',
      headers: { 'x-webhook-token': 'nope' }, payload: { name: 'a' },
    });
    expect(wrong.statusCode).toBe(401);
    expect(ctx.__extras.runAndRecordCalls.length).toBe(0);

    const ok = await app.inject({
      method: 'POST', url: '/api/workflows/hooks/hello',
      headers: { 'x-webhook-token': 's3cret' }, payload: { name: 'a' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ ok: true, runId: 'run-1', correlationId: null });
    expect(ctx.__extras.runAndRecordCalls.length).toBe(1);
    expect(ctx.__extras.runAndRecordCalls[0].workflowId).toBe('wf-hook');
    expect(ctx.__extras.runAndRecordCalls[0].source).toBe('webhook');
  });

  // --- SEC-06: workflow reads are manager-gated + list redacts secrets ---

  it('GET /api/workflows as lab_technician → 403 (SEC-06)', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = TECHNICIAN_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({ method: 'GET', url: '/api/workflows' });
    expect(res.statusCode).toBe(403);
  });

  it('GET /api/workflows/:id as lab_technician → 403 (SEC-06)', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = TECHNICIAN_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({ method: 'GET', url: '/api/workflows/wf-secret' });
    expect(res.statusCode).toBe(403);
  });

  it('GET /api/workflows as lab_manager → 200 and the LIST redacts node secrets (SEC-06)', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);

    // Seed a PLAINTEXT definition directly (bypass the sealing POST path) so this test
    // exercises the read-surface redaction against stray plaintext (defense in depth).
    await ctx.workflows.store.create(SECRET_WORKFLOW);
    const res = await app.inject({ method: 'GET', url: '/api/workflows' });
    expect(res.statusCode).toBe(200);
    const list = res.json();
    expect(list.length).toBe(1);
    const raw = JSON.stringify(list);
    // The webhook secret must NOT appear anywhere in the list response.
    expect(raw).not.toContain('sup3r-secret');
    // The Authorization header value must be masked, not leaked.
    expect(raw).not.toContain('Bearer tok');
    // The trigger node's `secret` field is stripped entirely.
    const trigger = list[0].definition.nodes.find((n: any) => n.id === 't1');
    expect(trigger.data.secret).toBeUndefined();
    // Non-secret data is preserved.
    expect(trigger.data.path).toBe('hook');
    // The HTTP headers blob (which holds an auth header) is masked WHOLE.
    const http = list[0].definition.nodes.find((n: any) => n.id === 'h1');
    expect(http.data.config.headers).toBe('***');
    // Non-header config is preserved.
    expect(http.data.config.url).toBe('https://x');
  });

  it('GET /api/workflows/:id as lab_manager → 200 and detail keeps FULL secrets (SEC-06)', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);

    // Seed plaintext directly: the detail endpoint returns the stored definition
    // verbatim (manager-gated, no read-time redaction).
    await ctx.workflows.store.create(SECRET_WORKFLOW);
    const res = await app.inject({ method: 'GET', url: '/api/workflows/wf-secret' });
    expect(res.statusCode).toBe(200);
    const w = res.json();
    const trigger = w.definition.nodes.find((n: any) => n.id === 't1');
    // Detail returns the stored definition verbatim (no redaction on the detail route).
    expect(trigger.data.secret).toBe('sup3r-secret');
    const http = w.definition.nodes.find((n: any) => n.id === 'h1');
    expect(http.data.config.headers.Authorization).toBe('Bearer tok');
  });

  // --- SEC-07: webhook fail-closed, header-only, constant-time, stripped input ---

  it('POST /api/workflows/hooks/:path with no configured secret → 401 (SEC-07 fail-closed)', async () => {
    const app = Fastify();
    const ctx = fakeCtx();
    ctx.workflows.webhooks.register('open', { workflowId: 'wf-open', secret: '' });
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({ method: 'POST', url: '/api/workflows/hooks/open', payload: {} });
    expect(res.statusCode).toBe(401);
    expect(ctx.__extras.runAndRecordCalls.length).toBe(0);
  });

  it('POST /api/workflows/hooks/:path with token only in query string → 401 (SEC-07 header-only)', async () => {
    const app = Fastify();
    const ctx = fakeCtx();
    ctx.workflows.webhooks.register('hello', { workflowId: 'wf-hook', secret: 's3cret' });
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({ method: 'POST', url: '/api/workflows/hooks/hello?token=s3cret', payload: {} });
    expect(res.statusCode).toBe(401);
    expect(ctx.__extras.runAndRecordCalls.length).toBe(0);
  });

  it('POST /api/workflows/hooks/:path strips auth headers from forwarded input (SEC-07)', async () => {
    const app = Fastify();
    const ctx = fakeCtx();
    ctx.workflows.webhooks.register('hello', { workflowId: 'wf-hook', secret: 's3cret' });
    registerWorkflowRoutes(app, ctx);

    const ok = await app.inject({
      method: 'POST', url: '/api/workflows/hooks/hello',
      headers: { 'x-webhook-token': 's3cret', authorization: 'Bearer leak', cookie: 'sid=abc' },
      payload: { name: 'a' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ctx.__extras.runAndRecordCalls.length).toBe(1);
    const forwarded = ctx.__extras.runAndRecordCalls[0].input as { headers: Record<string, unknown> };
    expect(forwarded.headers['x-webhook-token']).toBeUndefined();
    expect(forwarded.headers.authorization).toBeUndefined();
    expect(forwarded.headers.cookie).toBeUndefined();
  });

  // --- SEC-08: artifact blob key constrained to the workflow-artifacts/ namespace ---

  it('GET /api/workflows/artifacts/* rejects a key outside the namespace (SEC-08)', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    let calledWith: string | undefined;
    const ctx = fakeCtx();
    ctx.blob = { get: async (k: string) => { calledWith = k; return Buffer.from('x'); } };
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({ method: 'GET', url: '/api/workflows/artifacts/plugin-assets/secret.bin' });
    expect([400, 404]).toContain(res.statusCode);
    expect(calledWith).toBeUndefined();
  });

  it('GET /api/workflows/artifacts/* rejects path traversal (SEC-08)', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    let calledWith: string | undefined;
    const ctx = fakeCtx();
    ctx.blob = { get: async (k: string) => { calledWith = k; return Buffer.from('x'); } };
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({ method: 'GET', url: '/api/workflows/artifacts/workflow-artifacts/..%2f..%2fsecret' });
    expect([400, 404]).toContain(res.statusCode);
    expect(calledWith).toBeUndefined();
  });

  it('GET /api/workflows/artifacts/* serves a valid namespaced key (SEC-08)', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    let calledWith: string | undefined;
    const ctx = fakeCtx();
    ctx.blob = { get: async (k: string) => { calledWith = k; return Buffer.from('artifact-bytes'); } };
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({ method: 'GET', url: '/api/workflows/artifacts/workflow-artifacts/abc/export.csv' });
    expect(res.statusCode).toBe(200);
    expect(calledWith).toBe('workflow-artifacts/abc/export.csv');
  });

  it('GET /api/workflows/nodes returns the host node descriptors', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);
    const res = await app.inject({ method: 'GET', url: '/api/workflows/nodes' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { nodes: Array<{ id: string; source: string; kind: string }> };
    expect(body.nodes.length).toBeGreaterThan(0);
    expect(body.nodes.some((n) => n.id === 'export-artifact' && n.source === 'host')).toBe(true);
  });

  it('GET /api/workflows/nodes merges enabled plugin nodes', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    ctx.plugins.list = async () => [{
      id: 'dhis2-sink', enabled: true,
      manifest: {
        schemaVersion: 1, type: 'plugin', id: 'dhis2-sink', version: '1.0.0',
        compatibility: { ceVersion: '*' },
        capabilities: [{ kind: 'host:connectors' }],
        payload: {
          kind: 'plugin', wasmSha256: 'a'.repeat(64),
          workflowNodes: [
            { id: 'aggregate-push', label: 'Push', kind: 'sink', entrypoint: 'wf_push_aggregate',
              ports: { inputs: [{ name: 'in' }], outputs: [] }, capabilities: ['host:connectors'] },
          ],
        },
      },
    }];
    registerWorkflowRoutes(app, ctx);
    const res = await app.inject({ method: 'GET', url: '/api/workflows/nodes' });
    const body = res.json() as { nodes: Array<{ id: string; source: string; pluginId?: string }> };
    const pluginNode = body.nodes.find((n) => n.id === 'dhis2-sink:aggregate-push');
    expect(pluginNode).toBeDefined();
    expect(pluginNode!.source).toBe('plugin');
    expect(pluginNode!.pluginId).toBe('dhis2-sink');
  });

  it('GET /api/workflows/node-options/:source resolves fhir-resource-types', async () => {
    const app = Fastify(); app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx(); registerWorkflowRoutes(app, ctx, { connectors: { list: async () => [{ id: 'c1', name: 'DHIS2 Demo', pluginId: 'dhis2-sink', type: null }] } });
    const res = await app.inject({ method: 'GET', url: '/api/workflows/node-options/fhir-resource-types' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(expect.arrayContaining([{ value: 'Patient', label: 'Patient' }]));
  });

  it('GET /api/workflows/node-options/connectors maps the connector list', async () => {
    const app = Fastify(); app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx(); registerWorkflowRoutes(app, ctx, { connectors: { list: async () => [{ id: 'c1', name: 'DHIS2 Demo', pluginId: 'dhis2-sink', type: null }] } });
    const res = await app.inject({ method: 'GET', url: '/api/workflows/node-options/connectors' });
    expect(res.json()).toEqual([{ value: 'c1', label: 'DHIS2 Demo' }]);
  });

  it('GET /api/workflows/node-options/connectors?pluginId= filters to the node plugin', async () => {
    const app = Fastify(); app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx, { connectors: { list: async () => [
      { id: 'c1', name: 'DHIS2 Demo', pluginId: 'dhis2-sink', type: null },
      { id: 'c2', name: 'Other Sink', pluginId: 'foo-sink', type: null },
    ] } });
    const all = await app.inject({ method: 'GET', url: '/api/workflows/node-options/connectors' });
    expect(all.json()).toEqual([{ value: 'c1', label: 'DHIS2 Demo' }, { value: 'c2', label: 'Other Sink' }]);
    const scoped = await app.inject({ method: 'GET', url: '/api/workflows/node-options/connectors?pluginId=dhis2-sink' });
    expect(scoped.json()).toEqual([{ value: 'c1', label: 'DHIS2 Demo' }]);
  });

  it('GET /api/workflows/node-options/:source returns [] for unknown source', async () => {
    const app = Fastify(); app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx(); registerWorkflowRoutes(app, ctx, { connectors: { list: async () => [] } });
    const res = await app.inject({ method: 'GET', url: '/api/workflows/node-options/unknown-source' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([]);
  });

  it('GET /api/workflows/node-options/:source is role-gated (technician 403)', async () => {
    const app = Fastify(); app.addHook('onRequest', async (req: any) => { req.user = TECHNICIAN_USER; });
    const ctx = fakeCtx(); registerWorkflowRoutes(app, ctx, { connectors: { list: async () => [] } });
    const res = await app.inject({ method: 'GET', url: '/api/workflows/node-options/connectors' });
    expect(res.statusCode).toBe(403);
  });

  it('GET /api/workflows/node-detail/dhis2-mapping returns {mapping,orgUnitMap} from plugin_data', async () => {
    const app = Fastify(); app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    ctx.pluginData.get = vi.fn().mockResolvedValue({ id: 'm1', definition: { orgUnitColumn: 'facility', columns: [] } });
    ctx.pluginData.list = vi.fn().mockResolvedValue([{ doc: { facilityId: 'fac-1', orgUnitId: 'OU_AAA' } }]);
    registerWorkflowRoutes(app, ctx);
    const res = await app.inject({ method: 'GET', url: '/api/workflows/node-detail/dhis2-mapping?value=m1' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ mapping: { orgUnitColumn: 'facility', columns: [] }, orgUnitMap: { 'fac-1': 'OU_AAA' } });
  });

  it('GET /api/workflows/node-detail/:source is role-gated (technician 403)', async () => {
    const app = Fastify(); app.addHook('onRequest', async (req: any) => { req.user = TECHNICIAN_USER; });
    registerWorkflowRoutes(app, fakeCtx());
    const res = await app.inject({ method: 'GET', url: '/api/workflows/node-detail/dhis2-mapping?value=m1' });
    expect(res.statusCode).toBe(403);
  });

  it('GET /api/workflows/nodes is role-gated (technician forbidden)', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = TECHNICIAN_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);
    const res = await app.inject({ method: 'GET', url: '/api/workflows/nodes' });
    expect(res.statusCode).toBe(403);
  });

  // --- Binary upload route ---

  it('POST /uploads stores an octet-stream body and returns a BinaryRef', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);
    const res = await app.inject({
      method: 'POST',
      url: '/api/workflows/w1/uploads?filename=a.csv',
      headers: { 'content-type': 'application/octet-stream' },
      payload: Buffer.from('hello'),
    });
    expect(res.statusCode).toBe(200);
    const ref = res.json();
    expect(ref).toMatchObject({ contentType: 'application/octet-stream', fileName: 'a.csv', byteSize: 5 });
    expect(ref.objectKey).toMatch(/^workflow-uploads\//);
    expect(ctx.blob.put).toHaveBeenCalled();
  });

  // Registers the REAL central error handler, as production does — an over-cap upload must answer
  // the app-wide {error, code, correlationId} contract, not a bespoke body only this route emits.
  it('POST /uploads rejects an over-cap body with 413 and the standard error contract', async () => {
    const app = Fastify({ logger: false });
    registerErrorHandler(app);
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    ctx.cfg.WORKFLOW_FILE_MAX_BYTES = 2;
    registerWorkflowRoutes(app, ctx);
    const res = await app.inject({
      method: 'POST',
      url: '/api/workflows/w1/uploads',
      headers: { 'content-type': 'application/octet-stream' },
      payload: Buffer.from('toolong'),
    });
    expect(res.statusCode).toBe(413);
    expect(res.json()).toMatchObject({ code: 'SY0413', error: 'request payload too large' });
    expect(res.json().correlationId).toBeTruthy();
  });

  it('indexes a workflow with an event trigger on create', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({
      method: 'POST',
      url: '/api/workflows',
      payload: {
        ...SAMPLE_WORKFLOW,
        id: 'wf-evt',
        definition: { nodes: [{ id: 'e', type: 'trigger', data: { triggerType: 'event', config: {} } }], edges: [] },
      },
    });
    expect(res.statusCode).toBe(200);
    expect(ctx.__extras.getEventIds()).toContain('wf-evt');
  });

  // --- SEC-06 T3: save-time extraction seals plaintext secrets into the store (refs only) ---

  // Builds a fakeCtx whose secretStore is a REAL pg-mem-backed WorkflowSecretStore so we can
  // assert the sealed rows + resolve back the originals.
  async function realSecretCtx() {
    const key = randomBytes(32).toString('base64');
    const db = await makeMigratedDb();
    const store = createWorkflowSecretStore(db);
    const ctx = fakeCtx();
    ctx.workflows.secretStore = store;
    ctx.cfg.SECRETS_ENCRYPTION_KEY = key;
    return { ctx, db, store, key };
  }
  const secretRows = (db: any, workflowId: string) =>
    db.selectFrom('workflow_secrets').selectAll().where('workflow_id', '=', workflowId).execute();

  it('POST seals the webhook secret + HTTP headers blob into the store (persisted def = refs only)', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const { ctx, db, store, key } = await realSecretCtx();
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({ method: 'POST', url: '/api/workflows', payload: SECRET_WORKFLOW });
    expect(res.statusCode).toBe(200);

    const stored = await ctx.workflows.store.get('wf-secret');
    const raw = JSON.stringify(stored);
    // ZERO cleartext in the persisted definition.
    expect(raw).not.toContain('sup3r-secret');
    expect(raw).not.toContain('Bearer tok');

    const trigger = stored.definition.nodes.find((n: any) => n.id === 't1');
    const http = stored.definition.nodes.find((n: any) => n.id === 'h1');
    // Both secret fields are now opaque refs.
    expect(typeof trigger.data.secret.secretRef).toBe('string');
    expect(typeof http.data.config.headers.secretRef).toBe('string');

    // The store holds the sealed values; resolve returns the originals.
    expect(await store.resolve(trigger.data.secret.secretRef, key)).toBe('sup3r-secret');
    const headersJson = await store.resolve(http.data.config.headers.secretRef, key);
    expect(JSON.parse(headersJson)).toEqual({ Authorization: 'Bearer tok', 'X-Keep': 'yes' });

    // Exactly two sealed rows for the workflow.
    expect((await secretRows(db, 'wf-secret')).length).toBe(2);
    await db.destroy();
  });

  it('duplicate makes a disabled copy with a fresh webhook secret and its own sealed secrets', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const { ctx, db, store, key } = await realSecretCtx();
    registerWorkflowRoutes(app, ctx);
    expect((await app.inject({ method: 'POST', url: '/api/workflows', payload: SECRET_WORKFLOW })).statusCode).toBe(200);

    const res = await app.inject({ method: 'POST', url: '/api/workflows/wf-secret/duplicate' });
    expect(res.statusCode).toBe(200);
    const copy = res.json();
    expect(copy.id).not.toBe('wf-secret');
    expect(copy.enabled).toBe(false);
    expect(copy.name).toBe(`${SECRET_WORKFLOW.name} (copy)`);
    expect(JSON.stringify(copy)).not.toContain('sup3r-secret');

    const trigger = copy.definition.nodes.find((n: any) => n.id === 't1');
    const http = copy.definition.nodes.find((n: any) => n.id === 'h1');
    const webhookSecret = await store.resolve(trigger.data.secret.secretRef, key);
    expect(webhookSecret).not.toBe('sup3r-secret');
    expect(webhookSecret).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.parse(await store.resolve(http.data.config.headers.secretRef, key))).toEqual({ Authorization: 'Bearer tok', 'X-Keep': 'yes' });
    expect((await secretRows(db, copy.id)).length).toBe(2);
    expect(ctx.__auditEvents.some((e: any) => e.action === 'workflow.duplicate' && e.entityId === copy.id)).toBe(true);

    // Deleting the original leaves the copy's secrets in place.
    expect((await app.inject({ method: 'DELETE', url: '/api/workflows/wf-secret' })).statusCode).toBe(200);
    expect(JSON.parse(await store.resolve(http.data.config.headers.secretRef, key))).toEqual({ Authorization: 'Bearer tok', 'X-Keep': 'yes' });
    expect(await store.resolve(trigger.data.secret.secretRef, key)).toBe(webhookSecret);
    await db.destroy();
  });

  it('a save the store refuses keeps the stored workflow and every secret it names (C1-5)', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const { ctx, db, store, key } = await realSecretCtx();
    registerWorkflowRoutes(app, ctx);
    const wf = (secret: string, path: string) => ({
      ...SAMPLE_WORKFLOW, id: 'wf-b', name: 'Lab B',
      definition: { nodes: [{ id: 't1', type: 'trigger', data: { triggerType: 'webhook', path, secret } }], edges: [] },
    });
    expect((await app.inject({ method: 'POST', url: '/api/workflows', payload: wf('old-secret', 'lab-b') })).statusCode).toBe(200);
    const before = await ctx.workflows.store.get('wf-b');
    const oldRef = before.definition.nodes[0].data.secret.secretRef;

    // Another workflow claims the new path after the route's own check and before this write.
    const realUpdate = ctx.workflows.store.update;
    ctx.workflows.store.update = async () => { throw new WebhookPathClaimedError('lab-new', 'Lab A results'); };
    const r = await app.inject({ method: 'PUT', url: '/api/workflows/wf-b', payload: wf('new-secret', 'lab-new') });
    ctx.workflows.store.update = realUpdate;

    expect(r.statusCode).toBe(409);
    expect(await ctx.workflows.store.get('wf-b')).toEqual(before);
    expect(await store.resolve(oldRef, key)).toBe('old-secret');
    // The secret the refused save sealed is gone too, so nothing is left behind.
    expect((await secretRows(db, 'wf-b')).map((row: any) => row.id)).toEqual([oldRef]);
    await db.destroy();
  });

  it('a save the store accepts drops the secrets the new definition no longer names', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const { ctx, db, store, key } = await realSecretCtx();
    registerWorkflowRoutes(app, ctx);
    const wf = (secret: string) => ({
      ...SAMPLE_WORKFLOW, id: 'wf-b', name: 'Lab B',
      definition: { nodes: [{ id: 't1', type: 'trigger', data: { triggerType: 'webhook', path: 'lab-b', secret } }], edges: [] },
    });
    await app.inject({ method: 'POST', url: '/api/workflows', payload: wf('old-secret') });
    expect((await app.inject({ method: 'PUT', url: '/api/workflows/wf-b', payload: wf('new-secret') })).statusCode).toBe(200);
    const ref = (await ctx.workflows.store.get('wf-b')).definition.nodes[0].data.secret.secretRef;
    expect(await store.resolve(ref, key)).toBe('new-secret');
    expect((await secretRows(db, 'wf-b')).map((row: any) => row.id)).toEqual([ref]);
    await db.destroy();
  });

  describe('overlapping saves of one workflow (C1-6)', () => {
    async function setup() {
      const app = Fastify();
      app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
      const { ctx, db, store, key } = await realSecretCtx();
      ctx.workflows.store = createWorkflowStore(db);
      registerWorkflowRoutes(app, ctx);
      const wf = (name: string, secret: unknown) => ({
        ...SAMPLE_WORKFLOW, id: 'wf-o', name,
        definition: { nodes: [{ id: 't1', type: 'trigger', data: { triggerType: 'webhook', path: 'lab-o', secret } }], edges: [] },
      });
      expect((await app.inject({ method: 'POST', url: '/api/workflows', payload: wf('First', 's-0') })).statusCode).toBe(200);
      const put = (body: unknown) => app.inject({ method: 'PUT', url: '/api/workflows/wf-o', payload: body as object });
      const refOf = async () => (await ctx.workflows.store.get('wf-o')).definition.nodes[0].data.secret.secretRef as string;
      return { app, ctx, db, store, key, wf, put, refOf };
    }
    const gate = () => { let open!: () => void; const p = new Promise<void>((r) => { open = r; }); return { p, open }; };

    it('a slow save whose clean-up runs after a newer save leaves the newer secret in place', async () => {
      const { ctx, db, store, key, wf, put, refOf } = await setup();
      const real = ctx.workflows.store.update.bind(ctx.workflows.store);
      const written = gate(), release = gate();
      let calls = 0;
      ctx.workflows.store.update = async (...args: any[]) => {
        const result = await (real as any)(...args);
        if (calls++ === 0) { written.open(); await release.p; }
        return result;
      };
      const saveA = put(wf('Save A', 's-a'));
      await written.p;                                   // A is stored; its clean-up has not run.
      expect((await put(wf('Save B', 's-b'))).statusCode).toBe(200);
      release.open();
      expect((await saveA).statusCode).toBe(200);
      const stored = await ctx.workflows.store.get('wf-o');
      expect(stored.name).toBe('Save B');
      expect(await store.resolve(await refOf(), key)).toBe('s-b');
      expect((await secretRows(db, 'wf-o')).map((r: any) => r.id)).toEqual([await refOf()]);
      await db.destroy();
    });

    it('of two saves from one version, the later write is refused as changed and leaves nothing behind', async () => {
      const { ctx, db, store, key, wf, put, refOf } = await setup();
      const real = ctx.workflows.store.update.bind(ctx.workflows.store);
      const reached = gate(), release = gate();
      let calls = 0;
      ctx.workflows.store.update = async (...args: any[]) => {
        if (calls++ === 0) { reached.open(); await release.p; }
        return (real as any)(...args);
      };
      const saveA = put(wf('Save A', 's-a'));
      await reached.p;                                   // A has read version 0 and sealed, not written.
      expect((await put(wf('Save B', 's-b'))).statusCode).toBe(200);
      release.open();
      const a = await saveA;
      expect(a.statusCode).toBe(409);
      expect(a.json().error).toBe('This workflow changed since you opened it. Reload it, then save again.');
      expect((await ctx.workflows.store.get('wf-o')).name).toBe('Save B');
      expect(await store.resolve(await refOf(), key)).toBe('s-b');
      expect((await secretRows(db, 'wf-o')).map((r: any) => r.id)).toEqual([await refOf()]);
      await db.destroy();
    });

    it('refuses a save that names a secret the stored version does not hold', async () => {
      const { db, wf, put, refOf } = await setup();
      const first = await refOf();
      expect((await put(wf('Second', 's-1'))).statusCode).toBe(200);
      // An editor tab opened before the second save still holds the first secret's reference.
      const r = await put(wf('Stale tab', { secretRef: first }));
      expect(r.statusCode).toBe(409);
      expect(r.json().error).toBe('This workflow changed since you opened it. Reload it, then save again.');
      await db.destroy();
    });
  });

  it('duplicate answers 404 for an unknown workflow', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    registerWorkflowRoutes(app, fakeCtx());
    expect((await app.inject({ method: 'POST', url: '/api/workflows/nope/duplicate' })).statusCode).toBe(404);
  });

  it('POST leaves a headers blob with NO auth header as plaintext (not extracted)', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const { ctx, db } = await realSecretCtx();
    registerWorkflowRoutes(app, ctx);

    const wf = {
      ...SAMPLE_WORKFLOW, id: 'wf-plain',
      definition: { nodes: [
        { id: 'h1', type: 'action', data: { action: 'http-request', config: { url: 'https://x', headers: { 'content-type': 'application/json' } } } },
      ], edges: [] },
    };
    const res = await app.inject({ method: 'POST', url: '/api/workflows', payload: wf });
    expect(res.statusCode).toBe(200);

    const stored = await ctx.workflows.store.get('wf-plain');
    const http = stored.definition.nodes.find((n: any) => n.id === 'h1');
    // Untouched — still the plaintext object, no secretRef.
    expect(http.data.config.headers).toEqual({ 'content-type': 'application/json' });
    expect((await secretRows(db, 'wf-plain')).length).toBe(0);
    await db.destroy();
  });

  it('resaving with the SAME refs keeps them — no new rows (idempotent GC)', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const { ctx, db } = await realSecretCtx();
    registerWorkflowRoutes(app, ctx);

    await app.inject({ method: 'POST', url: '/api/workflows', payload: SECRET_WORKFLOW });
    const firstIds = (await secretRows(db, 'wf-secret')).map((r: any) => r.id).sort();
    expect(firstIds.length).toBe(2);

    // Round-trip the sealed (ref) definition back — exactly what the builder resubmits.
    const sealedDef = (await ctx.workflows.store.get('wf-secret')).definition;
    const res = await app.inject({ method: 'PUT', url: '/api/workflows/wf-secret', payload: { ...SECRET_WORKFLOW, definition: sealedDef } });
    expect(res.statusCode).toBe(200);

    const afterIds = (await secretRows(db, 'wf-secret')).map((r: any) => r.id).sort();
    expect(afterIds).toEqual(firstIds); // same rows, none added
    await db.destroy();
  });

  it('changing one secret mints a new ref and GCs the old row; the unchanged ref is kept', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const { ctx, db, store, key } = await realSecretCtx();
    registerWorkflowRoutes(app, ctx);

    await app.inject({ method: 'POST', url: '/api/workflows', payload: SECRET_WORKFLOW });
    const sealed = (await ctx.workflows.store.get('wf-secret')).definition;
    const oldSecretRef = sealed.nodes.find((n: any) => n.id === 't1').data.secret.secretRef;
    const headersRef = sealed.nodes.find((n: any) => n.id === 'h1').data.config.headers.secretRef;

    // PUT: change the webhook secret (new PLAINTEXT), keep the headers as its unchanged ref.
    const nextDef = {
      nodes: [
        { id: 't1', type: 'trigger', data: { triggerType: 'webhook', path: 'hook', secret: 'rotated-secret' } },
        { id: 'h1', type: 'action', data: { action: 'http-request', config: { url: 'https://x', headers: { secretRef: headersRef } } } },
      ],
      edges: [],
    };
    const res = await app.inject({ method: 'PUT', url: '/api/workflows/wf-secret', payload: { ...SECRET_WORKFLOW, definition: nextDef } });
    expect(res.statusCode).toBe(200);

    const stored = (await ctx.workflows.store.get('wf-secret')).definition;
    const newSecretRef = stored.nodes.find((n: any) => n.id === 't1').data.secret.secretRef;
    // A fresh ref for the changed value; the unchanged headers ref is preserved.
    expect(newSecretRef).not.toBe(oldSecretRef);
    expect(stored.nodes.find((n: any) => n.id === 'h1').data.config.headers.secretRef).toBe(headersRef);
    // The old secret row is GC'd; the new + kept rows resolve.
    expect((await secretRows(db, 'wf-secret')).length).toBe(2);
    await expect(store.resolve(oldSecretRef, key)).rejects.toThrow(/not found/i);
    expect(await store.resolve(newSecretRef, key)).toBe('rotated-secret');
    expect(await store.resolve(headersRef, key)).toBe(JSON.stringify({ Authorization: 'Bearer tok', 'X-Keep': 'yes' }));
    await db.destroy();
  });

  it('seals a webhook secret whose literal value is the string "null" (emptiness is value-shaped)', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const { ctx, db, store, key } = await realSecretCtx();
    registerWorkflowRoutes(app, ctx);

    const wf = {
      ...SAMPLE_WORKFLOW, id: 'wf-nullsecret',
      definition: { nodes: [
        { id: 't1', type: 'trigger', data: { triggerType: 'webhook', path: 'hook', secret: 'null' } },
      ], edges: [] },
    };
    const res = await app.inject({ method: 'POST', url: '/api/workflows', payload: wf });
    expect(res.statusCode).toBe(200);

    const stored = await ctx.workflows.store.get('wf-nullsecret');
    const trigger = stored.definition.nodes.find((n: any) => n.id === 't1');
    // NOT dropped — sealed into a ref that resolves back to the literal 'null'.
    expect(typeof trigger.data.secret.secretRef).toBe('string');
    expect(await store.resolve(trigger.data.secret.secretRef, key)).toBe('null');
    expect((await secretRows(db, 'wf-nullsecret')).length).toBe(1);
    await db.destroy();
  });

  it('DELETE cascades — the workflow_secrets rows are removed', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const { ctx, db } = await realSecretCtx();
    registerWorkflowRoutes(app, ctx);

    await app.inject({ method: 'POST', url: '/api/workflows', payload: SECRET_WORKFLOW });
    expect((await secretRows(db, 'wf-secret')).length).toBe(2);

    const res = await app.inject({ method: 'DELETE', url: '/api/workflows/wf-secret' });
    expect(res.statusCode).toBe(200);
    expect((await secretRows(db, 'wf-secret')).length).toBe(0);
    await db.destroy();
  });

  it('end-to-end: a saved webhook secret (sealed → ref) verifies on the incoming hook (SEC-06 T4)', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const { ctx, db, key } = await realSecretCtx();
    // Resolve the saved definition and sealed reference at request time.
    ctx.workflows.webhooks = createSharedWebhookResolver({
      findByPath: async () => ctx.workflows.store.list(),
      resolveRef: (ref: string) => ctx.workflows.secretStore.resolve(ref, key).catch(() => null),
    });
    registerWorkflowRoutes(app, ctx);

    const save = await app.inject({
      method: 'POST', url: '/api/workflows',
      payload: {
        ...SAMPLE_WORKFLOW, id: 'wf-hook-e2e',
        definition: { nodes: [
          { id: 't1', type: 'trigger', data: { triggerType: 'webhook', path: 'hooke2e', secret: 'live-token' } },
        ], edges: [] },
      },
    });
    expect(save.statusCode).toBe(200);

    // The saved definition contains a reference. Lookup resolves it when requested.
    const stored = await ctx.workflows.store.get('wf-hook-e2e');
    expect(typeof stored.definition.nodes[0].data.secret.secretRef).toBe('string');
    expect((await ctx.workflows.webhooks.resolve('hooke2e'))?.secret).toBe('live-token');

    // Wrong token → 401; correct token → 200 + a recorded run.
    const wrong = await app.inject({
      method: 'POST', url: '/api/workflows/hooks/hooke2e',
      headers: { 'x-webhook-token': 'nope' }, payload: {},
    });
    expect(wrong.statusCode).toBe(401);
    expect(ctx.__extras.runAndRecordCalls.length).toBe(0);

    const ok = await app.inject({
      method: 'POST', url: '/api/workflows/hooks/hooke2e',
      headers: { 'x-webhook-token': 'live-token' }, payload: { name: 'a' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ctx.__extras.runAndRecordCalls.length).toBe(1);
    expect(ctx.__extras.runAndRecordCalls[0].workflowId).toBe('wf-hook-e2e');
    await db.destroy();
  });

  it('end-to-end: an unresolvable webhook secret ref fails closed — 401, no run (SEC-06 T4)', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const { ctx, db } = await realSecretCtx();
    // A resolver that always returns null simulates a deleted / mis-keyed / rotated secret.
    // Lookup returns secret:null and the hook route refuses the request.
    ctx.workflows.webhooks = createSharedWebhookResolver({ findByPath: async () => ctx.workflows.store.list(), resolveRef: async () => null });
    registerWorkflowRoutes(app, ctx);

    const save = await app.inject({
      method: 'POST', url: '/api/workflows',
      payload: {
        ...SAMPLE_WORKFLOW, id: 'wf-hook-unresolvable',
        definition: { nodes: [
          { id: 't1', type: 'trigger', data: { triggerType: 'webhook', path: 'hookbrick', secret: 'live-token' } },
        ], edges: [] },
      },
    });
    expect(save.statusCode).toBe(200);
    expect((await ctx.workflows.webhooks.resolve('hookbrick'))?.secret).toBeNull();

    // Even the (formerly-correct) token is rejected — the plaintext was never registered.
    const res = await app.inject({
      method: 'POST', url: '/api/workflows/hooks/hookbrick',
      headers: { 'x-webhook-token': 'live-token' }, payload: {},
    });
    expect(res.statusCode).toBe(401);
    expect(ctx.__extras.runAndRecordCalls.length).toBe(0);
    await db.destroy();
  });

  it('saving a secret-bearing workflow with SECRETS_ENCRYPTION_KEY unset fails closed — nothing persisted', async () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const { ctx, db } = await realSecretCtx();
    ctx.cfg.SECRETS_ENCRYPTION_KEY = undefined; // no key → put throws ConfigError
    registerWorkflowRoutes(app, ctx);

    const res = await app.inject({ method: 'POST', url: '/api/workflows', payload: SECRET_WORKFLOW });
    // A missing server key is a server-config fault (valid payload) → 503, not 4xx.
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toMatch(/SECRETS_ENCRYPTION_KEY/);
    // No partial persist: neither the workflow nor any secret row exists.
    expect(await ctx.workflows.store.get('wf-secret')).toBeUndefined();
    expect((await secretRows(db, 'wf-secret')).length).toBe(0);
    await db.destroy();
  });

  it('marks seeded workflows as protected in the list response', async () => {
    const app = Fastify();
    const ctx = fakeCtx();
    (ctx as any).workflows.store.list = async () => ([
      { id: 'wf-ingest', name: 'Ingest', definition: { nodes: [], edges: [] } },
      { id: 'wf-mine', name: 'Mine', definition: { nodes: [], edges: [] } },
    ]);
    app.addHook('onRequest', async (req) => {
      req.user = { id: 'a', username: 'a', displayName: null, roles: ['lab_admin'], capabilities: ['workflows.view'] } as never;
    });
    registerWorkflowRoutes(app, ctx as never);

    const res = await app.inject({ method: 'GET', url: '/api/workflows' });
    const byId = Object.fromEntries(res.json().map((w: any) => [w.id, w.protected]));
    expect(byId['wf-ingest']).toBe(true);
    expect(byId['wf-mine']).toBe(false);
  });

  it('refuses to delete a protected system workflow', async () => {
    const app = Fastify();
    const ctx = fakeCtx();
    app.addHook('onRequest', async (req) => {
      req.user = { id: 'a', username: 'a', displayName: null, roles: ['lab_admin'], capabilities: ['workflows.edit'] } as never;
    });
    registerWorkflowRoutes(app, ctx as never);

    const res = await app.inject({ method: 'DELETE', url: '/api/workflows/wf-ingest' });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain('cannot be deleted');
  });

  it('DELETE /api/workflows/:id refuses wf-ingest with form capture/ingest dependency message', async () => {
    const app = Fastify();
    const ctx = fakeCtx();
    app.addHook('onRequest', async (req) => {
      req.user = { id: 'a', username: 'a', displayName: null, roles: ['lab_admin'], capabilities: ['workflows.edit'] } as never;
    });
    registerWorkflowRoutes(app, ctx as never);

    const res = await app.inject({ method: 'DELETE', url: '/api/workflows/wf-ingest' });
    expect(res.statusCode).toBe(409);
    const error = res.json().error;
    expect(error).toContain('cannot be deleted');
    expect(error).toContain('Form capture and automated ingest both run through it');
  });

  it('DELETE /api/workflows/:id refuses wf-sample-reactive without form capture/ingest dependency message', async () => {
    const app = Fastify();
    const ctx = fakeCtx();
    app.addHook('onRequest', async (req) => {
      req.user = { id: 'a', username: 'a', displayName: null, roles: ['lab_admin'], capabilities: ['workflows.edit'] } as never;
    });
    registerWorkflowRoutes(app, ctx as never);

    const res = await app.inject({ method: 'DELETE', url: '/api/workflows/wf-sample-reactive' });
    expect(res.statusCode).toBe(409);
    const error = res.json().error;
    expect(error).toContain('cannot be deleted');
    expect(error).not.toContain('Form capture and automated ingest');
  });

  it('GET /api/workflows/:id returns protected=true for a seeded workflow', async () => {
    const app = Fastify();
    const ctx = fakeCtx();
    app.addHook('onRequest', async (req) => {
      req.user = { id: 'a', username: 'a', displayName: null, roles: ['lab_admin'], capabilities: ['workflows.view'] } as never;
    });
    registerWorkflowRoutes(app, ctx as never);

    // Seed a protected workflow into the store
    await ctx.workflows.store.create({ id: 'wf-ingest', name: 'Ingest', description: null, definition: { nodes: [], edges: [] }, enabled: true, createdBy: null });

    const res = await app.inject({ method: 'GET', url: '/api/workflows/wf-ingest' });
    expect(res.statusCode).toBe(200);
    expect(res.json().protected).toBe(true);
  });

  it('GET /api/workflows/:id returns protected=false for a non-seeded workflow', async () => {
    const app = Fastify();
    const ctx = fakeCtx();
    app.addHook('onRequest', async (req) => {
      req.user = { id: 'a', username: 'a', displayName: null, roles: ['lab_admin'], capabilities: ['workflows.view'] } as never;
    });
    registerWorkflowRoutes(app, ctx as never);

    // Create a non-protected custom workflow
    await ctx.workflows.store.create({ id: 'wf-custom', name: 'Custom', description: null, definition: { nodes: [], edges: [] }, enabled: true, createdBy: null });

    const res = await app.inject({ method: 'GET', url: '/api/workflows/wf-custom' });
    expect(res.statusCode).toBe(200);
    expect(res.json().protected).toBe(false);
  });

  it('reset preserves the webhook secret so existing tokens keep working', async () => {
    const app = Fastify();
    const ctx = fakeCtx();
    let saved: any;
    (ctx as any).workflows.store.get = async () => ({
      id: 'wf-ingest', name: 'mangled',
      definition: { nodes: [{ id: 't', type: 'webhook', data: { templateId: 'webhook-trigger', secret: { secretRef: 'wsec_ORIGINAL' } } }], edges: [] },
    });
    (ctx as any).workflows.store.update = async (_id: string, wf: any) => { saved = wf; return wf; };
    app.addHook('onRequest', async (req) => {
      req.user = { id: 'a', username: 'a', displayName: null, roles: ['lab_admin'], capabilities: ['workflows.edit'] } as never;
    });
    registerWorkflowRoutes(app, ctx as never);

    const res = await app.inject({ method: 'POST', url: '/api/workflows/wf-ingest/reset' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, secretPreserved: true });
    const trigger = saved.definition.nodes.find((n: any) => n.data?.templateId === 'webhook-trigger');
    expect(trigger.data.secret.secretRef).toBe('wsec_ORIGINAL');
  });

  it('refuses to reset a workflow that is not a system workflow', async () => {
    const app = Fastify();
    const ctx = fakeCtx();
    app.addHook('onRequest', async (req) => {
      req.user = { id: 'a', username: 'a', displayName: null, roles: ['lab_admin'], capabilities: ['workflows.edit'] } as never;
    });
    registerWorkflowRoutes(app, ctx as never);

    const res = await app.inject({ method: 'POST', url: '/api/workflows/wf-custom/reset' });
    expect(res.statusCode).toBe(400);
  });
});

describe('workflow reset — SEC-06 sealing (no plaintext secret persisted or audited)', () => {
  // The seed mints its webhook secret with randomUUID(), so a raw UUID anywhere in the
  // persisted definition or the audit payload IS the leak this guards against.
  const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

  function resetApp(ctx: any) {
    const app = Fastify();
    app.addHook('onRequest', async (req) => {
      req.user = { id: 'a', username: 'a', displayName: null, roles: ['lab_admin'], capabilities: ['workflows.edit'] } as never;
    });
    registerWorkflowRoutes(app, ctx as never);
    return app;
  }

  it('seals the freshly minted webhook secret when there is NOTHING to carry over', async () => {
    const ctx = fakeCtx();
    let saved: any;
    // A gutted graph — precisely the recovery case reset exists for. rebuildSystemWorkflow
    // finds no secretRef to carry over, so the rebuilt graph holds the seed's PLAINTEXT
    // randomUUID() secret. Before the fix that string went straight into the DB + audit log.
    (ctx as any).workflows.store.get = async () => ({ id: 'wf-ingest', name: 'gutted', definition: { nodes: [], edges: [] } });
    (ctx as any).workflows.store.update = async (_id: string, wf: any) => { saved = wf; return wf; };
    const app = resetApp(ctx);

    const res = await app.inject({ method: 'POST', url: '/api/workflows/wf-ingest/reset' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, secretPreserved: false });

    // The webhook node's secret is an opaque ref, not a plain string.
    const trigger = saved.definition.nodes.find((n: any) => n.data?.templateId === 'webhook-trigger');
    expect(typeof trigger.data.secret).toBe('object');
    expect(typeof trigger.data.secret.secretRef).toBe('string');
    expect(trigger.data.secret.secretRef).toMatch(/^wsec_/);

    // Nothing UUID-shaped survives into the persisted definition...
    expect(JSON.stringify(saved)).not.toMatch(UUID_RE);
    // ...nor into the audit payload (`after`, and the whole event for good measure).
    const evt = ctx.__auditEvents.find((e: any) => e.action === 'workflow.reset');
    expect(evt).toBeTruthy();
    expect(JSON.stringify(evt)).not.toMatch(UUID_RE);
    expect(evt.metadata).toEqual({ secretPreserved: false });

    // The plaintext really did land in the secret STORE (sealed), not nowhere.
    const stored = Array.from(ctx.__secretStore.rows.values()).map((r: any) => r.value);
    expect(stored.some((v: string) => UUID_RE.test(v))).toBe(true);
  });

  // An UNSEALED graph (seeded before SEC-06, imported, or written by a path that skipped
  // extractWorkflowSecrets) holds the token as plaintext. That string IS the live token, so the
  // reset must carry the VALUE over and let the seal turn it into a ref — minting a fresh UUID
  // here would kill every sender in exchange for a token nobody can ever read back.
  it('carries a PLAINTEXT stored webhook secret through the reset, sealed', async () => {
    const ctx = fakeCtx();
    let saved: any;
    (ctx as any).workflows.store.get = async () => ({
      id: 'wf-ingest', name: 'unsealed',
      definition: { nodes: [{ id: 't', type: 'webhook', data: { templateId: 'webhook-trigger', secret: 'live-plaintext-token' } }], edges: [] },
    });
    (ctx as any).workflows.store.update = async (_id: string, wf: any) => { saved = wf; return wf; };
    const app = resetApp(ctx);

    const res = await app.inject({ method: 'POST', url: '/api/workflows/wf-ingest/reset' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, secretPreserved: true });

    // Persisted as a ref, never as cleartext...
    const trigger = saved.definition.nodes.find((n: any) => n.data?.templateId === 'webhook-trigger');
    expect(trigger.data.secret.secretRef).toMatch(/^wsec_/);
    expect(JSON.stringify(saved)).not.toContain('live-plaintext-token');
    // ...and the token behind that ref is the SAME one senders already hold.
    const stored = ctx.__secretStore.rows.get(trigger.data.secret.secretRef);
    expect(stored.value).toBe('live-plaintext-token');
  });

  // The persisted half of this scenario is covered above ('carries a PLAINTEXT stored webhook
  // secret through the reset, sealed'); the audit event is a SEPARATE write path
  // (recordAuditEvent does no masking of its own) and previously carried the plaintext token
  // verbatim in `before` — a live credential, since reset now CARRIES it over instead of
  // invalidating it, readable by anyone holding audit.view (including system_auditor).
  it('masks a plaintext webhook secret out of the reset audit event before-image', async () => {
    const ctx = fakeCtx();
    (ctx as any).workflows.store.get = async () => ({
      id: 'wf-ingest', name: 'unsealed',
      definition: { nodes: [{ id: 't', type: 'webhook', data: { templateId: 'webhook-trigger', secret: 'live-plaintext-token' } }], edges: [] },
    });
    (ctx as any).workflows.store.update = async (_id: string, wf: any) => wf;
    const app = resetApp(ctx);

    const res = await app.inject({ method: 'POST', url: '/api/workflows/wf-ingest/reset' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, secretPreserved: true });

    const evt = ctx.__auditEvents.find((e: any) => e.action === 'workflow.reset');
    expect(evt).toBeTruthy();
    expect(JSON.stringify(evt.before)).not.toContain('live-plaintext-token');
    expect(JSON.stringify(evt)).not.toContain('live-plaintext-token');
  });

  it('GCs secret rows orphaned by the restored graph (deleteExcept runs)', async () => {
    const ctx = fakeCtx();
    // Two rows exist for wf-ingest: the webhook token (carried over) and one belonging to an
    // HTTP node that the mangled graph had but the seeded default does not.
    ctx.__secretStore.rows.set('wsec_KEEP', { workflowId: 'wf-ingest', value: 'live-token' });
    ctx.__secretStore.rows.set('wsec_ORPHAN', { workflowId: 'wf-ingest', value: '{"authorization":"Bearer x"}' });
    (ctx as any).workflows.store.get = async () => ({
      id: 'wf-ingest', name: 'mangled',
      definition: {
        nodes: [
          { id: 't', type: 'webhook', data: { templateId: 'webhook-trigger', secret: { secretRef: 'wsec_KEEP' } } },
          { id: 'h', type: 'action', data: { templateId: 'http', config: { headers: { secretRef: 'wsec_ORPHAN' } } } },
        ],
        edges: [],
      },
    });
    (ctx as any).workflows.store.update = async (_id: string, wf: any) => wf;
    const app = resetApp(ctx);

    const res = await app.inject({ method: 'POST', url: '/api/workflows/wf-ingest/reset' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ secretPreserved: true });
    expect(ctx.__secretStore.rows.has('wsec_KEEP')).toBe(true);
    expect(ctx.__secretStore.rows.has('wsec_ORPHAN')).toBe(false);
  });

  it('reports secretPreserved=true for wf-sample-reactive (no webhook token exists)', async () => {
    const ctx = fakeCtx();
    (ctx as any).workflows.store.get = async () => ({ id: 'wf-sample-reactive', name: 'mangled', definition: { nodes: [], edges: [] } });
    (ctx as any).workflows.store.update = async (_id: string, wf: any) => wf;
    const app = resetApp(ctx);

    const res = await app.inject({ method: 'POST', url: '/api/workflows/wf-sample-reactive/reset' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, secretPreserved: true });
    const evt = ctx.__auditEvents.find((e: any) => e.action === 'workflow.reset');
    expect(evt.metadata).toEqual({ secretPreserved: true });
  });

  it('maps the fail-closed ConfigError to 503 and persists nothing', async () => {
    const ctx = fakeCtx();
    ctx.cfg.SECRETS_ENCRYPTION_KEY = undefined; // sealing the fresh secret must fail closed
    let updateCalls = 0;
    (ctx as any).workflows.store.get = async () => ({ id: 'wf-ingest', name: 'gutted', definition: { nodes: [], edges: [] } });
    (ctx as any).workflows.store.update = async (_id: string, wf: any) => { updateCalls++; return wf; };
    const app = resetApp(ctx);

    const res = await app.inject({ method: 'POST', url: '/api/workflows/wf-ingest/reset' });
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toContain('SECRETS_ENCRYPTION_KEY');
    expect(updateCalls).toBe(0);
    expect(ctx.__auditEvents.some((e: any) => e.action === 'workflow.reset')).toBe(false);
  });

  it('keeps the 400 / 404 guards ahead of the sealing path', async () => {
    const ctx = fakeCtx();
    const app = resetApp(ctx);
    // not a system workflow → 400 (checked before any store read)
    expect((await app.inject({ method: 'POST', url: '/api/workflows/wf-custom/reset' })).statusCode).toBe(400);
    // system workflow that is not stored → 404
    expect((await app.inject({ method: 'POST', url: '/api/workflows/wf-ingest/reset' })).statusCode).toBe(404);
  });
});

// Map to FHIR: the mapping sheet's routes. The api is the real one, built over fakes, so the wire
// shapes below are what a caller gets. Made-up values only.
describe('map to fhir routes', () => {
  const VIEWER = { id: 'u3', username: 'viewer', displayName: null, roles: ['viewer'], capabilities: ['workflows.view'] };
  const PACKS = seededStarterPacks().map((p) => ({ id: p.id, resourceType: p.resourceType, entries: p.entries }));
  const emptyMeta = { fhir: 0, form: 0, mapped: 0, held: 0, heldReasons: [] as string[], notes: [] as string[] };

  function build(user: any, mapToFhir?: (i: any) => Promise<any>) {
    const ctx = fakeCtx();
    const calls: any[] = [];
    ctx.workflows.mapToFhir = createMapToFhirApi({
      mapToFhir: async (input: any) => {
        calls.push(input);
        if (mapToFhir) return mapToFhir(input);
        return { out: [], held: [{ json: { item: input.items[0].json, reason: 'no mapping for this shape' } }], heldIndexes: [0], meta: { ...emptyMeta, held: 1, heldReasons: ['no mapping for this shape'] } };
      },
      packs: async () => PACKS,
      conceptMaps: async () => [{ url: 'urn:test:codes', name: 'Test codes' }],
      localSourceSystems: async () => ['urn:test:src'],
    });
    const app = Fastify();
    registerErrorHandler(app as any);
    app.addHook('onRequest', async (req: any) => { if (user) req.user = user; });
    registerWorkflowRoutes(app, ctx);
    return { app, ctx, calls };
  }
  const post = (app: any, url: string, payload: unknown) => app.inject({ method: 'POST', url, payload });
  const cfg = { targetId: 'lab-result', formIds: [], mappings: [] };

  it('GET targets answers { targets } and is not read as a workflow id', async () => {
    const { app } = build(VIEWER);
    const res = await app.inject({ method: 'GET', url: '/api/workflows/map/targets?locale=fr' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(Object.keys(body)).toEqual(['targets']);
    expect(body.targets[0].id).toBe('lab-result');
    expect(body.targets[0]).toEqual(expect.objectContaining({ name: expect.any(String), records: expect.any(Array), fields: expect.any(Array), links: expect.any(Array) }));
    const en = (await app.inject({ method: 'GET', url: '/api/workflows/map/targets' })).json();
    const unknown = (await app.inject({ method: 'GET', url: '/api/workflows/map/targets?locale=zz' })).json();
    expect(unknown).toEqual(en);
    expect(body.targets[0].fields.map((f: any) => f.label)).not.toEqual(en.targets[0].fields.map((f: any) => f.label));
  });

  it('GET code-lists answers the lab map first, then stored maps', async () => {
    const { app } = build(VIEWER);
    const res = await app.inject({ method: 'GET', url: '/api/workflows/map/code-lists' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      codeLists: [
        { url: 'urn:openldr:terminology:local-map', name: '', local: true, sourceSystems: ['urn:test:src'] },
        { url: 'urn:test:codes', name: 'Test codes', local: false, sourceSystems: [] },
      ],
    });
  });

  it('POST suggest answers { suggestions }', async () => {
    const { app } = build(MANAGER_USER);
    const res = await post(app, '/api/workflows/map/suggest', { targetId: 'lab-result', fieldNames: ['dob'], locale: 'en' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ suggestions: [{ targetPath: 'Patient.birthDate', field: 'dob', score: expect.any(Number) }] });
  });

  it('POST suggest: unknown target is 404; bad bodies are 400', async () => {
    const { app } = build(MANAGER_USER);
    expect((await post(app, '/api/workflows/map/suggest', { targetId: 'nope', fieldNames: ['a'] })).statusCode).toBe(404);
    expect((await post(app, '/api/workflows/map/suggest', { fieldNames: ['a'] })).statusCode).toBe(400);
    expect((await post(app, '/api/workflows/map/suggest', { targetId: 'lab-result', fieldNames: 'a' })).statusCode).toBe(400);
    expect((await post(app, '/api/workflows/map/suggest', { targetId: 'lab-result', fieldNames: Array.from({ length: 501 }, (_, i) => `c${i}`) })).statusCode).toBe(400);
    expect((await post(app, '/api/workflows/map/suggest', { targetId: 'lab-result', fieldNames: ['x'.repeat(201)] })).statusCode).toBe(400);
    expect((await post(app, '/api/workflows/map/suggest', { targetId: 'lab-result', fieldNames: Array.from({ length: 500 }, () => 'x'.repeat(200)) })).statusCode).toBe(200);
  });

  it('POST test pins the result shapes, one per item, in order', async () => {
    let n = 0;
    const { app, calls } = build(MANAGER_USER, async (input) => {
      n += 1;
      if (n === 1) return { out: [{ json: { resourceType: 'Patient', id: 'p-1' } }, { json: { resourceType: 'Specimen', id: 's-1' } }], held: [], heldIndexes: [], meta: { ...emptyMeta, mapped: 1 } };
      if (n === 2) return { out: [], held: [{ json: { item: input.items[0].json, reason: 'needs a value', field: 'Patient.birthDate' } }], heldIndexes: [0], meta: { ...emptyMeta, held: 1, heldReasons: ['needs a value'] } };
      return { out: [{ json: { resourceType: 'Patient', id: 'p-3' } }], held: [], heldIndexes: [], meta: { ...emptyMeta, fhir: 1 } };
    });
    const res = await post(app, '/api/workflows/map/test', { config: cfg, items: [{ a: 1 }, { b: 2 }, { resourceType: 'Patient', id: 'p-3' }] });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      results: [
        { ok: true, kind: 'mapped', resourceTypes: ['Patient', 'Specimen'], resources: [{ resourceType: 'Patient', id: 'p-1' }, { resourceType: 'Specimen', id: 's-1' }] },
        { ok: false, reason: 'needs a value', field: 'Patient.birthDate' },
        { ok: true, kind: 'fhir', resourceTypes: ['Patient'], resources: [{ resourceType: 'Patient', id: 'p-3' }] },
      ],
    });
    expect(calls).toHaveLength(3);
  });

  it('POST test gives "no mapping for this shape" for an unknown shape', async () => {
    const { app } = build(MANAGER_USER);
    const res = await post(app, '/api/workflows/map/test', { config: cfg, items: [{ zz_col: 'v' }] });
    expect(res.json()).toEqual({ results: [{ ok: false, reason: 'no mapping for this shape' }] });
  });

  it('POST test refuses 21 items and no items, and takes 20', async () => {
    const { app, calls } = build(MANAGER_USER);
    const items = (n: number) => Array.from({ length: n }, (_, i) => ({ c: i }));
    const over = await post(app, '/api/workflows/map/test', { config: cfg, items: items(21) });
    expect(over.statusCode).toBe(400);
    expect(JSON.stringify(over.json())).toContain('20');
    expect(calls).toHaveLength(0);
    expect((await post(app, '/api/workflows/map/test', { config: cfg, items: [] })).statusCode).toBe(400);
    expect((await post(app, '/api/workflows/map/test', { config: cfg })).statusCode).toBe(400);
    expect((await post(app, '/api/workflows/map/test', { config: cfg, items: items(20) })).statusCode).toBe(200);
    expect(calls).toHaveLength(20);
  });

  it('POST test: a config fault is a 400 with the service message', async () => {
    const { app } = build(MANAGER_USER, async () => { throw new Error('Map to FHIR node config: no map target nope'); });
    const res = await post(app, '/api/workflows/map/test', { config: { ...cfg, targetId: 'nope' }, items: [{ a: 1 }] });
    expect(res.statusCode).toBe(400);
    expect(JSON.stringify(res.json())).toContain('Map to FHIR node config: no map target nope');
  });

  it('POST test stores nothing and writes no audit row', async () => {
    const { app, ctx } = build(MANAGER_USER);
    await post(app, '/api/workflows/map/test', { config: cfg, items: [{ a: 1 }] });
    await post(app, '/api/workflows/map/suggest', { targetId: 'lab-result', fieldNames: ['dob'] });
    expect(ctx.__auditEvents).toHaveLength(0);
    expect(await ctx.workflows.store.list()).toHaveLength(0);
  });

  it('a viewer cannot call the two EDIT routes; no capability cannot call any', async () => {
    const viewer = build(VIEWER);
    expect((await post(viewer.app, '/api/workflows/map/suggest', { targetId: 'lab-result', fieldNames: ['a'] })).statusCode).toBe(403);
    expect((await post(viewer.app, '/api/workflows/map/test', { config: cfg, items: [{ a: 1 }] })).statusCode).toBe(403);
    const tech = build(TECHNICIAN_USER);
    for (const url of ['/api/workflows/map/targets', '/api/workflows/map/code-lists']) {
      expect((await tech.app.inject({ method: 'GET', url })).statusCode).toBe(403);
    }
    expect((await post(tech.app, '/api/workflows/map/suggest', { targetId: 'lab-result', fieldNames: ['a'] })).statusCode).toBe(403);
    expect((await post(tech.app, '/api/workflows/map/test', { config: cfg, items: [{ a: 1 }] })).statusCode).toBe(403);
    const anon = build(null);
    expect((await anon.app.inject({ method: 'GET', url: '/api/workflows/map/targets' })).statusCode).toBe(401);
  });

  it('an invalid JSON body answers 400 with fixed text and keeps the body out of the log', async () => {
    const lines: string[] = [];
    const stream = { write: (l: string) => { lines.push(l); } };
    const ctx = fakeCtx();
    const app = Fastify({ logger: { level: 'trace', stream } });
    registerErrorHandler(app as any);
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    registerWorkflowRoutes(app, ctx);
    for (const url of ['/api/workflows/map/test', '/api/workflows/map/suggest']) {
      const res = await app.inject({ method: 'POST', url, headers: { 'content-type': 'application/json' }, payload: '{"items":[{"name":"QZX-1"' });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'request body is not valid JSON' });
      expect(res.body).not.toContain('QZX');
    }
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('')).not.toContain('QZX');
  });
});

describe('one enabled workflow per webhook path', () => {
  const hook = (id: string, name: string, path: string, enabled: boolean) => ({
    ...SAMPLE_WORKFLOW, id, name, enabled,
    definition: { nodes: [{ id: 't1', type: 'trigger', data: { triggerType: 'webhook', path, secret: `s-${id}` } }], edges: [] },
  });
  async function setup() {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);
    const post = (w: unknown) => app.inject({ method: 'POST', url: '/api/workflows', payload: w as object });
    const put = (w: { id: string }) => app.inject({ method: 'PUT', url: `/api/workflows/${w.id}`, payload: w as object });
    return { app, ctx, post, put };
  }

  it('refuses a second enabled workflow on a path, naming the first, and stores nothing', async () => {
    const { ctx, post } = await setup();
    expect((await post(hook('wf-a', 'Lab A results', 'lab-a', true))).statusCode).toBe(200);
    const r = await post(hook('wf-b', 'Lab A copy', '/lab-a/', true));
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toBe('The webhook path "lab-a" is already used by the enabled workflow "Lab A results". Change this workflow\'s webhook path, or disable one of them.');
    expect(await ctx.workflows.store.get('wf-b')).toBeUndefined();
  });

  it('lets a disabled workflow share the path, and refuses enabling it while the other is enabled', async () => {
    const { post, put } = await setup();
    await post(hook('wf-a', 'Lab A results', 'lab-a', true));
    expect((await post(hook('wf-c', 'Lab A copy', 'lab-a', false))).statusCode).toBe(200);
    expect((await put(hook('wf-c', 'Lab A copy', 'lab-a', true))).statusCode).toBe(409);
    expect((await put(hook('wf-c', 'Lab A copy', 'lab-c', true))).statusCode).toBe(200);
  });

  it('answers 409 when the database refuses the claim because another save took the path at the same moment', async () => {
    const { ctx, post } = await setup();
    ctx.workflows.store.create = async () => { throw new WebhookPathClaimedError('lab-a', 'Lab A results'); };
    const r = await post(hook('wf-b', 'Lab A copy', 'lab-a', true));
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toBe('The webhook path "lab-a" is already used by the enabled workflow "Lab A results". Change this workflow\'s webhook path, or disable one of them.');
  });

  it('lets a workflow save again on its own path', async () => {
    const { post, put } = await setup();
    await post(hook('wf-a', 'Lab A results', 'lab-a', true));
    expect((await put({ ...hook('wf-a', 'Lab A results, renamed', 'lab-a', true) })).statusCode).toBe(200);
  });
});

describe('workflow on/off and stale saves (follow-up C7-1)', () => {
  const hookWorkflow = (id: string, name: string, path: string, over: Record<string, unknown> = {}) => ({
    id, name, description: null, enabled: true, createdBy: null,
    definition: { nodes: [{ id: 't1', type: 'trigger', data: { triggerType: 'webhook', path } }], edges: [] },
    ...over,
  });
  const setup = () => {
    const app = Fastify();
    app.addHook('onRequest', async (req: any) => { req.user = MANAGER_USER; });
    const ctx = fakeCtx();
    registerWorkflowRoutes(app, ctx);
    return { app, ctx };
  };

  // A schedule that is saved must start without a restart: every save route stores it and queues its
  // first run (bootstrap syncWorkflowSchedules, the same code the CLI calls).
  describe('a saved schedule', () => {
    const timed = (id: string, over: Record<string, unknown> = {}) => ({
      id, name: 'Timed', description: null, enabled: true, createdBy: null,
      definition: { nodes: [{ id: 'tick', type: 'trigger', position: { x: 0, y: 0 }, data: { triggerType: 'schedule', cron: '*/5 * * * *', tz: 'UTC' } }], edges: [] },
      ...over,
    });
    const queued = (ctx: any, id: string) => (ctx.scheduleQueue.published as any[]).filter((e) => e.type === 'workflow.schedule.due' && e.payload.workflowId === id);
    const rowOf = async (ctx: any, id: string) => ctx.workflows.schedules.get(id, 'tick');

    it('creating one queues its first run and stores the time', async () => {
      const { app, ctx } = setup();
      const res = await app.inject({ method: 'POST', url: '/api/workflows', payload: timed('wf-t1') });
      expect(res.statusCode).toBeLessThan(300);
      const row = await rowOf(ctx, 'wf-t1');
      expect(row).toMatchObject({ enabled: true });
      expect(row.nextDueAt).toBeTruthy();
      expect(queued(ctx, 'wf-t1').map((e) => e.payload.dueAt)).toEqual([row.nextDueAt]);
    });

    it('one that is saved switched off is stored switched off, and nothing is queued', async () => {
      const { app, ctx } = setup();
      await app.inject({ method: 'POST', url: '/api/workflows', payload: timed('wf-t2', { enabled: false }) });
      expect(await rowOf(ctx, 'wf-t2')).toMatchObject({ enabled: false, nextDueAt: null });
      expect(queued(ctx, 'wf-t2')).toEqual([]);
    });

    it('switching it off stores that, and switching it on queues a run', async () => {
      const { app, ctx } = setup();
      await app.inject({ method: 'POST', url: '/api/workflows', payload: timed('wf-t3') });
      await app.inject({ method: 'PUT', url: '/api/workflows/wf-t3/enabled', payload: { enabled: false } });
      expect(await rowOf(ctx, 'wf-t3')).toMatchObject({ enabled: false, nextDueAt: null });
      expect(queued(ctx, 'wf-t3')).toHaveLength(1);
      await app.inject({ method: 'PUT', url: '/api/workflows/wf-t3/enabled', payload: { enabled: true } });
      expect(await rowOf(ctx, 'wf-t3')).toMatchObject({ enabled: true });
      expect(queued(ctx, 'wf-t3')).toHaveLength(2);
    });

    it('saving one workflow leaves the stored time of another alone', async () => {
      const { app, ctx } = setup();
      await app.inject({ method: 'POST', url: '/api/workflows', payload: timed('wf-a1') });
      // A is overdue: its run is queued and its worker is late.
      (await rowOf(ctx, 'wf-a1')).nextDueAt = '2020-01-01T00:00:00.000Z';
      await app.inject({ method: 'POST', url: '/api/workflows', payload: timed('wf-b1') });
      expect((await rowOf(ctx, 'wf-a1')).nextDueAt).toBe('2020-01-01T00:00:00.000Z');
      expect(queued(ctx, 'wf-a1')).toHaveLength(1);
    });

    it('a save still succeeds when the run cannot be queued, and the time is not left stored', async () => {
      const { app, ctx } = setup();
      (ctx as any).scheduleQueue.failing = true;
      const res = await app.inject({ method: 'POST', url: '/api/workflows', payload: timed('wf-t4') });
      expect(res.statusCode).toBeLessThan(300);
      expect(await rowOf(ctx, 'wf-t4')).toMatchObject({ enabled: true, nextDueAt: null });
    });
  });

  it('PUT enabled changes only enabled, so a toggle never brings back an older graph or name', async () => {
    const { app } = setup();
    await app.inject({ method: 'POST', url: '/api/workflows', payload: hookWorkflow('wf-a', 'Old', 'a-path') });
    await app.inject({ method: 'PUT', url: '/api/workflows/wf-a', payload: hookWorkflow('wf-a', 'New', 'a-path', { description: 'Edited' }) });
    const res = await app.inject({ method: 'PUT', url: '/api/workflows/wf-a/enabled', payload: { enabled: false } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: 'wf-a', name: 'New', description: 'Edited', enabled: false });
  });

  it('an editor save that leaves out enabled and description keeps the stored ones', async () => {
    const { app } = setup();
    await app.inject({ method: 'POST', url: '/api/workflows', payload: hookWorkflow('wf-b', 'B', 'b-path', { description: 'Nightly' }) });
    await app.inject({ method: 'PUT', url: '/api/workflows/wf-b/enabled', payload: { enabled: false } });
    const { enabled: _e, description: _d, ...body } = hookWorkflow('wf-b', 'B renamed', 'b-path');
    const res = await app.inject({ method: 'PUT', url: '/api/workflows/wf-b', payload: body });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ name: 'B renamed', description: 'Nightly', enabled: false });
  });

  it('refuses to enable a workflow whose webhook path an enabled workflow holds, naming it', async () => {
    const { app, ctx } = setup();
    await app.inject({ method: 'POST', url: '/api/workflows', payload: hookWorkflow('wf-c', 'Holder', 'shared') });
    await app.inject({ method: 'POST', url: '/api/workflows', payload: hookWorkflow('wf-d', 'Copy', 'shared', { enabled: false }) });
    const res = await app.inject({ method: 'PUT', url: '/api/workflows/wf-d/enabled', payload: { enabled: true } });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain('Holder');
    expect((await ctx.workflows.store.get('wf-d')).enabled).toBe(false);
  });

  it('audits enable and disable, answers 404 for an unknown id and 400 for a bad body', async () => {
    const { app, ctx } = setup();
    await app.inject({ method: 'POST', url: '/api/workflows', payload: hookWorkflow('wf-e', 'E', 'e-path') });
    await app.inject({ method: 'PUT', url: '/api/workflows/wf-e/enabled', payload: { enabled: false } });
    await app.inject({ method: 'PUT', url: '/api/workflows/wf-e/enabled', payload: { enabled: true } });
    expect(ctx.__auditEvents.map((e: any) => e.action)).toEqual(expect.arrayContaining(['workflow.disable', 'workflow.enable']));
    expect((await app.inject({ method: 'PUT', url: '/api/workflows/nope/enabled', payload: { enabled: true } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'PUT', url: '/api/workflows/wf-e/enabled', payload: { enabled: 'yes' } })).statusCode).toBe(400);
  });
});
