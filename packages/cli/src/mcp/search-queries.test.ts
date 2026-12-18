import { describe, expect, it, vi } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

// Built like command-list.test.ts: the real command list must build with no server and no database settings. The config loader and
// the context builders throw here, so a call to any of them fails the command.
const throwers = vi.hoisted(() => ({
  loadConfig: vi.fn(() => { throw new Error('loadConfig called'); }),
  createAppContext: vi.fn(() => { throw new Error('createAppContext called'); }),
  createDbContext: vi.fn(() => { throw new Error('createDbContext called'); }),
}));
vi.mock('@openldr/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@openldr/config')>()),
  loadConfig: throwers.loadConfig,
}));
vi.mock('@openldr/bootstrap', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@openldr/bootstrap')>()),
  createAppContext: throwers.createAppContext,
  createDbContext: throwers.createDbContext,
}));

import { buildProgram } from '../program';
import { listCommands } from '../command-list';
import { registerOpenldrTools, searchCommands, SEARCH_LIMIT, type McpMode } from './tools';

// Ordinary phrases a person or a small model types, each with the command it must find. The first
// two are what Gemma typed in checklist row C1 on 2026-12-12; the old search answered with nothing,
// then with four commands that did not include `user create`.
const QUERIES: [query: string, command: string][] = [
  ['create user role', 'user create'],
  ['create a user', 'user create'],
  ['show all users', 'user list'],
  ['list users', 'user list'],
  ['check for an update', 'update check'],
  ['audit log', 'audit list'],
  ['register the source of a facility list', 'facilities register-source'],
  ['facility source', 'facilities register-source'],
  ['list the codes in a value set', 'terminology expand'],
  ['value set codes', 'terminology expand'],
  ['list roles', 'roles list'],
  ['backup now', 'backup now'],
];

describe('search on the real command list', () => {
  const rows = listCommands(buildProgram());
  async function connect(mode: McpMode) {
    const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js');
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
    const server = new McpServer({ name: 't', version: '0' });
    registerOpenldrTools(server, { mode, list: async () => rows, run: async () => ({ exitCode: 0, stdout: '', stderr: '', truncated: false }) });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'c', version: '0' });
    await Promise.all([server.connect(a), client.connect(b)]);
    return client;
  }

  it.each(QUERIES)('"%s" finds %s among the first three', (query, command) => {
    expect(searchCommands(rows, query, 'server').slice(0, 3).map((r) => r.path)).toContain(command);
  });
  it.each([
    ['restore user', 'user activate', /restore.*local ID from user list/i],
    ['restore disabled account', 'user activate', /restore/i],
    ['reactivate user', 'user activate', /reactivate/i],
    ['enable user', 'user activate', /enable/i],
    ['disable user', 'user deactivate', /disable.*local ID from user list/i],
    ['disable user on site', 'sync job disable-user', /ask the site/i],
    ['role permissions members', 'roles list', /permissions.*member count/i],
    ['inspect role', 'roles show', /permissions.*member count/i],
  ] as const)('"%s" ranks %s first', (query, command, description) => {
    const first = searchCommands(rows, query, 'server')[0];
    expect(first?.path).toBe(command);
    expect(first?.description).toMatch(description);
  });
  it('still lists user create for "user role", after the commands with role in their name', () => {
    // Gemma's second try in row C1. The role commands fit it better, so they come first.
    expect(searchCommands(rows, 'user role', 'server').map((r) => r.path)).toContain('user create');
  });
  it('finds whoami from "who am i" where it is offered, on the laptop', () => {
    expect(searchCommands(rows, 'who am i', 'laptop')[0]!.path).toBe('whoami');
    // On the server whoami, health and user reset-password are not offered, so no query finds them.
    for (const q of ['who am i', 'health', 'user reset-password']) {
      expect(searchCommands(rows, q, 'server').map((r) => r.path)).not.toContain(q === 'who am i' ? 'whoami' : q);
    }
  });
  it('says through the tool how many matched when the list is cut', async () => {
    const client = await connect('server');
    const r = await client.callTool({ name: 'search_commands', arguments: { query: 'sync' } }) as { content: { text: string }[] };
    const matches = JSON.parse(r.content[0]!.text) as { path: string }[];
    expect(matches).toHaveLength(SEARCH_LIMIT);
    expect(r.content[1]!.text).toMatch(new RegExp(`^Showing the best ${SEARCH_LIMIT} of \\d+ matching commands\\. Add words to narrow the search\\.$`));
    expect(JSON.parse(r.content[2]!.text)).toEqual(rows.find((row) => row.path === matches[0]!.path));
    const few = await client.callTool({ name: 'search_commands', arguments: { query: 'keygen' } }) as { content: { text: string }[] };
    expect(few.content).toHaveLength(1);
  });
  it('says that signing in and out is done in a shell, when the search is about it', async () => {
    // Row S4: Gemma searched "sign out" and "logout" and was offered only user end-sessions.
    const client = await connect('laptop');
    const note = 'Signing in and out is not a command here. Run openldr login or openldr logout in a terminal; this connection keeps the sign-in it started with.';
    for (const query of ['sign out', 'logout', 'sign in again', 'login']) {
      const r = await client.callTool({ name: 'search_commands', arguments: { query } }) as CallToolResult;
      expect(r.structuredContent).toMatchObject({ bestMatch: null });
      expect(r.content[1]).toEqual({ type: 'text', text: note });
      for (const block of r.content.slice(2)) {
        expect(block).toMatchObject({ type: 'text', text: expect.stringMatching(/^Showing the best /) });
      }
    }
    const other = await client.callTool({ name: 'search_commands', arguments: { query: 'user create' } }) as { content: { text: string }[] };
    expect(other.content.map((c) => c.text)).not.toContain(note);
  });
  it('points generic password reset searches to Studio and keeps remote results available', async () => {
    const client = await connect('server');

    const local = await client.callTool({ name: 'search_commands', arguments: { query: 'reset password' } }) as CallToolResult;
    expect(local.structuredContent).toMatchObject({
      bestMatch: null,
      matches: expect.arrayContaining([expect.objectContaining({ path: 'sync job reset-password' })]),
    });
    expect(local.content[1]).toMatchObject({ type: 'text', text: expect.stringMatching(/Studio.*Reset password/) });
    const remote = await client.callTool({ name: 'search_commands', arguments: { query: 'reset password on a site' } });
    expect(remote.structuredContent).toMatchObject({ bestMatch: { path: 'sync job reset-password', destructive: true } });
    expect(remote.content).not.toContainEqual(local.content[1]);
  });
  it('puts an exact command name first', () => {
    expect(searchCommands(rows, 'user create', 'server')[0]!.path).toBe('user create');
    expect(searchCommands(rows, 'roles list', 'server')[0]!.path).toBe('roles list');
  });
});
