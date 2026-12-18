// Layer under test: POST /api/mcp (mcp-routes.ts) in a real Fastify listening on 127.0.0.1 port 0,
// with the real POST /api/cli/run beside it and the real runner starting the fake CLI in
// __fixtures__ (never the real one). An MCP SDK client talks to it over real HTTP. The signed-in
// account comes from a test header, as in cli-routes.test.ts; the header is forwarded to the inner
// /api/cli/run the way the Authorization header is in production. Linux only.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { AuditEventInput, AuditStore } from '@openldr/audit';
import { keyFixture } from './access-key.test-support';
import type { CommandEntry } from '@openldr/cli/mcp';
import type { RequestActor } from './auth-plugin';
import { createCliRunner, resolveCliEntry } from './cli-runner';
import { registerCliRoutes } from './cli-routes';
import { loadCommandList, registerMcpRoutes } from './mcp-routes';

const FAKE = fileURLToPath(new URL('./__fixtures__/fake-cli.mjs', import.meta.url));
const VERSION = '7.7.7';

const USERS: Record<string, RequestActor> = {
  admin: { id: 'u-admin', username: 'admin', displayName: 'Admin', roles: [], capabilities: ['audit.view', 'roles.manage', 'terminology.view'] },
  viewer: { id: 'u-viewer', username: 'viewer', displayName: null, roles: [], capabilities: [] },
};

const entry = (path: string, kind: CommandEntry['kind'], extra: Partial<CommandEntry> = {}): CommandEntry => ({
  path, description: path, arguments: [], options: [], kind, capability: kind === 'app' ? 'audit.view' : null, alsoRequires: [], destructive: false, ...extra,
});
const LIST: CommandEntry[] = [
  entry('audit list', 'app'),
  entry('roles delete', 'app', { capability: 'roles.manage', destructive: true }),
  entry('test-catalog export', 'app', { capability: 'terminology.view' }),
  entry('commands', 'local'),
  entry('db reset', 'recovery', { destructive: true }),
];

interface Harness { app: FastifyInstance; url: string; audit: AuditEventInput[]; started(): number; work: string }
const open: Harness[] = [];
const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const c of closers.splice(0)) await c();
  for (const h of open.splice(0)) {
    await h.app.close();
    rmSync(h.work, { recursive: true, force: true });
  }
});

async function harness(): Promise<Harness> {
  const work = mkdtempSync(join(tmpdir(), 'mcp-routes-'));
  const app = Fastify();
  app.addHook('onRequest', async (req) => {
    const name = req.headers['x-test-user'];
    if (typeof name === 'string' && USERS[name]) req.user = USERS[name];
  });
  const audit: AuditEventInput[] = [];
  const store = { record: async (e: AuditEventInput) => { audit.push(e); return { ...e, id: String(audit.length), occurredAt: '' }; } } as unknown as AuditStore;
  const runner = createCliRunner({ maxRunning: 2 });
  let started = 0;
  const realStart = runner.start;
  runner.start = (slot, input) => { started += 1; return realStart(slot, input); };
  const logger = { info() {}, warn() {}, error() {}, debug() {}, trace() {}, fatal() {}, child() { return logger; } };
  const ctx = { cfg: { TERMINOLOGY_WORK_DIR: work, CLI_MAX_RUNNING: 2 }, audit: store, logger: logger as never };
  registerCliRoutes(app, ctx, { runner, entry: () => FAKE, version: VERSION });
  registerMcpRoutes(app, ctx, { list: async () => LIST, version: VERSION, forwardHeaders: ['x-test-user'] });
  const url = await app.listen({ host: '127.0.0.1', port: 0 });
  const h = { app, url, audit, started: () => started, work };
  open.push(h);
  return h;
}

async function client(h: Harness, user?: string): Promise<Client> {
  const headers: Record<string, string> = user ? { 'x-test-user': user } : {};
  const c = new Client({ name: 'test', version: 'test' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${h.url}/api/mcp`), { requestInit: { headers } }));
  return c;
}
const text = (r: unknown) => ((r as { content: { text: string }[] }).content[0]!.text);
const run = (c: Client, path: string, args: string[] = [], confirm?: boolean) =>
  c.callTool({ name: 'run_command', arguments: confirm === undefined ? { path, args } : { path, args, confirm } });

describe('POST /api/mcp', () => {
  it('answers 401 with no credential and starts nothing', async () => {
    const h = await harness();
    const r = await fetch(`${h.url}/api/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: 'authentication required' });
    expect(h.started()).toBe(0);
  });

  it('answers 405 to GET and DELETE', async () => {
    const h = await harness();
    for (const method of ['GET', 'DELETE']) {
      const r = await fetch(`${h.url}/api/mcp`, { method, headers: { 'x-test-user': 'admin' } });
      expect(r.status, method).toBe(405);
    }
  });

  it('lists the three tools for a signed-in caller', async () => {
    const h = await harness();
    const c = await client(h, 'admin');
    expect((await c.listTools()).tools.map((t) => t.name).sort()).toEqual(['describe_command', 'run_command', 'search_commands']);
  });

  it('runs an app command through /api/cli/run, as the caller, with one audit row', async () => {
    const h = await harness();
    const c = await client(h, 'admin');
    const r = await run(c, 'audit list', ['--limit', '5']);
    expect(r.isError).toBeFalsy();
    const body = { exitCode: 0, stdout: '["list","--limit","5"]\n', stderr: 'admin\n', truncated: false };
    expect(r.structuredContent).toEqual(body);
    expect(JSON.parse(text(r))).toEqual(body);
    expect(h.started()).toBe(1);
    expect(h.audit).toHaveLength(1);
  });

  it('marks a nonzero exit as an error and keeps the command output', async () => {
    const h = await harness();
    const c = await client(h, 'admin');
    const r = await run(c, 'audit list', ['--fail']);
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ exitCode: 4, stderr: 'admin\n' });
    expect(JSON.parse(text(r))).toEqual(r.structuredContent);
  });

  it('run_command passes a 403 refusal through, with the text the CLI prints', async () => {
    const h = await harness();
    const c = await client(h, 'viewer');
    const r = await run(c, 'audit list');
    expect(r.isError).toBe(true);
    expect(text(r)).toBe('This account lacks the capability audit.view.');
    expect(r.structuredContent).toEqual({ refused: text(r) });
    expect(h.started()).toBe(0);
  });

  it('refuses recovery and local commands before /api/cli/run', async () => {
    const h = await harness();
    const c = await client(h, 'admin');
    const a = await run(c, 'db reset', [], true);
    expect([a.isError, text(a)]).toEqual([true, 'db reset works on the database itself. Run it by hand on the server.']);
    const b = await run(c, 'commands', ['--json']);
    expect([b.isError, text(b)]).toEqual([true, 'commands runs on your own machine. Use openldr mcp on your laptop.']);
    expect(h.started()).toBe(0);
    expect(h.audit).toEqual([]);
  });

  it('refuses a destructive command without confirm and starts nothing', async () => {
    const h = await harness();
    const c = await client(h, 'admin');
    const r = await run(c, 'roles delete', ['r1']);
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('confirm: true');
    expect(h.started()).toBe(0);
  });

  it('refuses a call that names a file, with the laptop message', async () => {
    const h = await harness();
    const c = await client(h, 'admin');
    const r = await run(c, 'test-catalog export', ['--out', 'x.csv']);
    expect([r.isError, text(r)]).toEqual([true, 'test-catalog export with a file runs only from openldr mcp on your laptop.']);
    expect(h.started()).toBe(0);
  });

  it('cuts output at 200,000 characters and says so', async () => {
    const h = await harness();
    const c = await client(h, 'admin');
    const body = JSON.parse(text(await run(c, 'audit list', ['--big']))) as { stdout: string; truncated: boolean };
    expect(body.stdout.length).toBe(200_000);
    expect(body.truncated).toBe(true);
  });
});

describe('POST /api/mcp, output in characters and no caching', () => {
  it('keeps multibyte output whole below the limit, and cuts at 200,000 characters above it', async () => {
    const h = await harness();
    const c = await client(h, 'admin');
    const small = JSON.parse(text(await run(c, 'audit list', ['--big-utf8', '110001']))) as { stdout: string; truncated: boolean };
    expect(small.stdout).toBe('é'.repeat(110_001));
    expect(small.truncated).toBe(false);
    const big = JSON.parse(text(await run(c, 'audit list', ['--big-utf8', '200001']))) as { stdout: string; truncated: boolean };
    expect(big.stdout).toBe('é'.repeat(200_000));
    expect(big.truncated).toBe(true);
  });

  it('never leaves half a surrogate pair at the cut', async () => {
    const h = await harness();
    const c = await client(h, 'admin');
    const r = JSON.parse(text(await run(c, 'audit list', ['--emoji-at-cut']))) as { stdout: string; truncated: boolean };
    expect(r.stdout).toBe('a'.repeat(199_999));
    expect(r.truncated).toBe(true);
  });

  it('answers with Cache-Control: no-store, for a tool call and for a refusal', async () => {
    const h = await harness();
    const init = (user?: string) => ({
      method: 'POST',
      headers: { ...(user ? { 'x-test-user': user } : {}), 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'run_command', arguments: { path: 'audit list', args: [] } } }),
    });
    const ok = await fetch(`${h.url}/api/mcp`, init('admin'));
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('no-store');
    expect(await ok.text()).toContain('exitCode');
    const no = await fetch(`${h.url}/api/mcp`, init());
    expect([no.status, no.headers.get('cache-control')]).toEqual([401, 'no-store']);
    const get = await fetch(`${h.url}/api/mcp`, { headers: { 'x-test-user': 'admin' } });
    expect([get.status, get.headers.get('cache-control')]).toEqual([405, 'no-store']);
  });
});

describe('loadCommandList', () => {
  it('reads the real command list from the CLI entry', async () => {
    const cli = resolveCliEntry(undefined);
    expect(cli).not.toBeNull();
    const list = await loadCommandList(cli!);
    expect(list.find((e) => e.path === 'roles create')).toMatchObject({ kind: 'app', capability: 'roles.manage' });
    expect(list.length).toBeGreaterThan(200);
  }, 60_000);
});

describe('behind the real auth plugin', () => {
  it('runs a command as the access key\'s account, records the key, and refuses a bad key', async () => {
    const work = mkdtempSync(join(tmpdir(), 'mcp-routes-real-'));
    const f = await keyFixture({ cfg: { CLI_ENTRY: FAKE, TERMINOLOGY_WORK_DIR: work } });
    closers.push(async () => { await f.close(); rmSync(work, { recursive: true, force: true }); });
    const url = await f.app.listen({ host: '127.0.0.1', port: 0 });
    const { key } = await f.makeKey('bot-id', 'backup job');

    const c = new Client({ name: 'test', version: 'test' });
    await c.connect(new StreamableHTTPClientTransport(new URL(`${url}/api/mcp`), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
    const search = JSON.parse(text(await c.callTool({ name: 'search_commands', arguments: { query: '' } }))) as { path: string }[];
    expect(search.map((r) => r.path)).toEqual(['user directory-list']);
    const r = await run(c, 'user directory-list');
    const body = JSON.parse(text(r)) as { exitCode: number; stdout: string };
    expect(body.exitCode).toBe(0);
    expect(JSON.parse(body.stdout)).toMatchObject({ id: 'bot-id', username: 'bot', keyName: 'backup job' });
    const rows = (await f.allAuditRows()).filter((row) => (row as { action: string }).action === 'cli.run');
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0])).toContain('backup job');
    expect(JSON.stringify(rows)).not.toContain(key);

    const bad = await fetch(`${url}/api/mcp`, {
      method: 'POST',
      headers: { authorization: 'Bearer not-a-key', 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(bad.status).toBe(401);
  }, 60_000);
});
