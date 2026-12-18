import { describe, expect, it } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CommandEntry } from '../command-list';
import { capOutput, cutText, describeCommand, offered, OUTPUT_LIMIT, refuseRun, registerOpenldrTools, SEARCH_LIMIT, searchCommands, type RunResult } from './tools';

const entry = (path: string, kind: CommandEntry['kind'], extra: Partial<CommandEntry> = {}): CommandEntry => ({
  path, description: `${path} description`, arguments: [], options: [], kind,
  capability: kind === 'app' ? 'x.manage' : null, alsoRequires: [], destructive: false, ...extra,
});

const LIST: CommandEntry[] = [
  entry('roles create', 'app', {
    description: 'Create a new role',
    arguments: [{ name: 'name', required: true, variadic: false }],
    options: [{ flags: '--caps <list>', description: 'comma-separated capability keys' }],
    capability: 'roles.manage',
  }),
  entry('roles delete', 'app', { destructive: true }),
  entry('test-catalog export', 'app', { description: 'Export the test catalog' }),
  entry('trust add', 'app', { arguments: [{ name: 'file', required: true, variadic: false }] }),
  entry('commands', 'local', { description: 'List every command, roles included' }),
  entry('login', 'local'),
  entry('logout', 'local'),
  entry('mcp', 'local'),
  entry('db reset', 'recovery', { destructive: true, description: 'Reset roles and everything' }),
];
const byPath = (p: string) => LIST.find((e) => e.path === p)!;

describe('offered', () => {
  it('offers app in both modes, local on the laptop only, recovery nowhere', () => {
    expect(offered(byPath('roles create'), 'laptop')).toBe(true);
    expect(offered(byPath('roles create'), 'server')).toBe(true);
    expect(offered(byPath('commands'), 'laptop')).toBe(true);
    expect(offered(byPath('commands'), 'server')).toBe(false);
    expect(offered(byPath('db reset'), 'laptop')).toBe(false);
    expect(offered(byPath('db reset'), 'server')).toBe(false);
  });
  it('hides login, logout and mcp everywhere', () => {
    for (const p of ['login', 'logout', 'mcp']) {
      expect(offered(byPath(p), 'laptop')).toBe(false);
      expect(offered(byPath(p), 'server')).toBe(false);
    }
  });
});

describe('searchCommands', () => {
  it('finds a command by a word of its path or description, case-insensitive, offered only', () => {
    const found = searchCommands(LIST, 'ROLE', 'server').map((r) => r.path);
    expect(found).toContain('roles create');
    expect(found).not.toContain('commands');
    expect(found).not.toContain('db reset');
  });
  it('ranks a command with more query words above one with fewer', () => {
    // An extra word no command has ("account") must not empty the result.
    expect(searchCommands(LIST, 'create a role account', 'server').map((r) => r.path)[0]).toBe('roles create');
    expect(searchCommands(LIST, 'delete role', 'server').map((r) => r.path)).toEqual(['roles delete', 'roles create']);
  });
  it('puts the exact command name first', () => {
    const list = [entry('roles create extra', 'app', { description: 'roles create roles create' }), ...LIST];
    expect(searchCommands(list, 'create roles', 'server')[0]!.path).toBe('roles create');
  });
  it('returns nothing for a query of only stop words, and every offered command for an empty one', () => {
    expect(searchCommands(LIST, 'the a of', 'server')).toEqual([]);
    expect(searchCommands(LIST, '   ', 'server').map((r) => r.path)).toEqual(['roles create', 'roles delete', 'test-catalog export', 'trust add']);
  });
  it('does not match a one-letter word inside a longer word', () => {
    expect(searchCommands(LIST, 'r', 'server')).toEqual([]);
    expect(searchCommands(LIST, 'x e', 'server')).toEqual([]);
  });
  it('matches a plural to its singular and back', () => {
    expect(searchCommands(LIST, 'role', 'server').map((r) => r.path)).toContain('roles delete');
    expect(searchCommands(LIST, 'exports', 'server').map((r) => r.path)).toEqual(['test-catalog export']);
  });
  it('finds a one-word command from its name typed as separate words', () => {
    const list = [...LIST, entry('whoami', 'app', { description: 'Show the signed-in account' })];
    expect(searchCommands(list, 'who am i', 'server').map((r) => r.path)).toEqual(['whoami']);
  });
  it('never returns a command that is not offered', () => {
    expect(searchCommands(LIST, 'login logout mcp reset commands', 'server')).toEqual([]);
    expect(searchCommands(LIST, 'commands', 'laptop').map((r) => r.path)).toEqual(['commands']);
  });
  it('cuts a long result at SEARCH_LIMIT', () => {
    const many = Array.from({ length: 40 }, (_, n) => entry(`thing make${n}`, 'app'));
    expect(searchCommands(many, 'thing', 'server')).toHaveLength(SEARCH_LIMIT);
  });
  it('returns path, description, kind and destructive only', () => {
    expect(searchCommands(LIST, 'roles delete', 'laptop')[0]).toEqual({
      path: 'roles delete', description: 'roles delete description', kind: 'app', destructive: true,
    });
  });
});

describe('describeCommand', () => {
  it('gives the whole entry for an offered path', () => {
    expect(describeCommand(LIST, 'trust add', 'server')).toEqual(byPath('trust add'));
  });
  it('gives null for an unknown path or one not offered in the mode', () => {
    expect(describeCommand(LIST, 'nope', 'laptop')).toBeNull();
    expect(describeCommand(LIST, 'commands', 'server')).toBeNull();
    expect(describeCommand(LIST, 'db reset', 'laptop')).toBeNull();
  });
});

describe('refuseRun', () => {
  const call = (path: string, args: string[] = [], confirm = false) => ({ path, args, confirm });
  it('refuses a whole command line in one item of args, and shows it split', () => {
    // Row M4: Gemma sent ["r-monthly-tb --frequency monthly --format pdf"] three times.
    expect(refuseRun(LIST, call('db reset', ['r1 --frequency monthly --format pdf'], true), 'laptop'))
      .toBe('Each word of the command line goes in its own item of args. Send args as ["r1","--frequency","monthly","--format","pdf"].');
    // A value with a space in it is fine on its own.
    expect(refuseRun(LIST, call('db reset', ['--name', 'My lab'], true), 'laptop')).not.toMatch(/own item/);
  });
  it('says that path is a command name when it is given a program file', () => {
    // Row G1: Gemma put the openldr program's own file in path, three times.
    expect(refuseRun(LIST, call('~/cu-test/site/openldr', ['facilities', 'add']), 'laptop'))
      .toBe('Unknown command: ~/cu-test/site/openldr. path takes a command name such as "facilities add", not a program file, and args holds only its options. Use search_commands to find it.');
  });
  it('refuses an unknown command', () => {
    expect(refuseRun(LIST, call('nope'), 'laptop')).toBe('Unknown command: nope. Use search_commands to find it.');
  });
  it('refuses a recovery command', () => {
    expect(refuseRun(LIST, call('db reset', [], true), 'laptop')).toBe('db reset works on the database itself. Run it by hand on the server.');
  });
  it('refuses login, logout and mcp as unknown', () => {
    expect(refuseRun(LIST, call('login'), 'laptop')).toBe('Unknown command: login. Use search_commands to find it.');
  });
  it('refuses a local command on the server', () => {
    expect(refuseRun(LIST, call('commands'), 'server')).toBe('commands runs on your own machine. Use openldr mcp on your laptop.');
  });
  it('refuses a destructive command without confirm, and allows it with confirm', () => {
    expect(refuseRun(LIST, call('roles delete', ['r1']), 'laptop')).toBe('roles delete changes or removes data. Call again with confirm: true if the user asked for it.');
    expect(refuseRun(LIST, call('roles delete', ['r1'], true), 'laptop')).toBeNull();
  });
  it('refuses an option file mark on the server, both spellings', () => {
    const msg = 'test-catalog export with a file runs only from openldr mcp on your laptop.';
    expect(refuseRun(LIST, call('test-catalog export', ['--out', 'x.csv']), 'server')).toBe(msg);
    expect(refuseRun(LIST, call('test-catalog export', ['--out=x.csv']), 'server')).toBe(msg);
    expect(refuseRun(LIST, call('test-catalog export'), 'server')).toBeNull();
  });
  it('refuses a required positional file mark on the server', () => {
    expect(refuseRun(LIST, call('trust add', ['peer.pem']), 'server')).toBe('trust add with a file runs only from openldr mcp on your laptop.');
  });
  it('lets the laptop pass files', () => {
    expect(refuseRun(LIST, call('test-catalog export', ['--out', 'x.csv']), 'laptop')).toBeNull();
    expect(refuseRun(LIST, call('trust add', ['peer.pem']), 'laptop')).toBeNull();
  });
});

describe('capOutput', () => {
  it('cuts at the limit and says so', () => {
    const cut = capOutput('a'.repeat(OUTPUT_LIMIT + 1));
    expect(OUTPUT_LIMIT).toBe(200_000);
    expect(cut.text.length).toBe(OUTPUT_LIMIT);
    expect(cut.cut).toBe(true);
    expect(capOutput('short')).toEqual({ text: 'short', cut: false });
  });
});

describe('cutText', () => {
  it('never leaves half a surrogate pair at the cut', () => {
    const text = `${'a'.repeat(OUTPUT_LIMIT - 1)}\u{1F600}`;
    const cut = capOutput(text);
    expect(cut.cut).toBe(true);
    expect(cut.text).toBe('a'.repeat(OUTPUT_LIMIT - 1));
    expect(cutText('ab\u{1F600}', 4)).toBe('ab\u{1F600}');
    expect(cutText('ab\u{1F600}c', 4)).toBe('ab\u{1F600}');
    expect(cutText('ab\u{1F600}c', 3)).toBe('ab');
  });
});

describe('registerOpenldrTools', () => {
  async function connect(run: (path: string, args: string[]) => Promise<RunResult>) {
    const server = new McpServer({ name: 'openldr', version: 'test' });
    registerOpenldrTools(server, { mode: 'server', list: async () => LIST, run });
    const client = new Client({ name: 'test', version: 'test' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    return client;
  }
  const text = (r: unknown) => ((r as { content: { text: string }[] }).content[0]!.text);

  it('offers exactly the three tools', async () => {
    const client = await connect(async () => ({ exitCode: 0, stdout: '', stderr: '', truncated: false }));
    const names = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual(['describe_command', 'run_command', 'search_commands']);
  });

  it('keeps the search text list and includes the same top entry as describe_command', async () => {
    const client = await connect(async () => ({ exitCode: 0, stdout: '', stderr: '', truncated: false }));
    const query = 'roles create';
    const searched = await client.callTool({ name: 'search_commands', arguments: { query } });
    const described = await client.callTool({ name: 'describe_command', arguments: { path: query } });
    const matches = searchCommands(LIST, query, 'server');
    const bestMatch = byPath(query);
    expect(JSON.parse(text(searched))).toEqual(matches);
    expect(searched.structuredContent).toEqual({ matches, bestMatch });
    expect(searched.content).toEqual([
      { type: 'text', text: JSON.stringify(matches) },
      { type: 'text', text: text(described) },
    ]);
  });

  it.each(['   ', 'zzz'])('keeps the compact search response for %j', async (query) => {
    const client = await connect(async () => ({ exitCode: 0, stdout: '', stderr: '', truncated: false }));
    const r = await client.callTool({ name: 'search_commands', arguments: { query } });
    const matches = searchCommands(LIST, query, 'server');
    expect(r.structuredContent).toEqual({ matches, bestMatch: null });
    expect(r.content).toEqual([{ type: 'text', text: JSON.stringify(matches) }]);
  });

  it('runs an allowed command and caps each stream', async () => {
    const calls: [string, string[]][] = [];
    const client = await connect(async (path, args) => {
      calls.push([path, args]);
      return { exitCode: 0, stdout: 'x'.repeat(OUTPUT_LIMIT + 5), stderr: 'y'.repeat(OUTPUT_LIMIT + 5), truncated: false };
    });
    const r = await client.callTool({ name: 'run_command', arguments: { path: 'roles create', args: ['demo'] } });
    expect(r.isError).toBeFalsy();
    const body = JSON.parse(text(r)) as RunResult;
    expect(calls).toEqual([['roles create', ['demo']]]);
    expect(body.stdout.length).toBe(OUTPUT_LIMIT);
    expect(body.stderr.length).toBe(OUTPUT_LIMIT);
    expect(body.truncated).toBe(true);
    expect(JSON.stringify(r.structuredContent) === text(r)).toBe(true);
  });

  it('refuses before running, and never calls run', async () => {
    let ran = false;
    const client = await connect(async () => { ran = true; return { exitCode: 0, stdout: '', stderr: '', truncated: false }; });
    const r = await client.callTool({ name: 'run_command', arguments: { path: 'roles delete', args: ['r1'] } });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('confirm: true');
    expect(r.structuredContent).toEqual({ refused: text(r) });
    expect(ran).toBe(false);
  });

  it('returns the original server refusal text and marks it as an error', async () => {
    const client = await connect(async () => ({ exitCode: 1, stdout: '', stderr: '', truncated: false, refused: 'This account lacks the capability users.manage.' }));
    const r = await client.callTool({ name: 'run_command', arguments: { path: 'roles create', args: [] } });
    expect(r.isError).toBe(true);
    expect(text(r)).toBe('This account lacks the capability users.manage.');
    expect(r.structuredContent).toEqual({ refused: text(r) });
  });

  it('marks a nonzero exit as an error and preserves the exit code and output', async () => {
    const body = { exitCode: 1, stdout: '', stderr: 'insufficient capability: users.manage', truncated: true };
    const client = await connect(async () => body);
    const r = await client.callTool({ name: 'run_command', arguments: { path: 'roles create', args: [] } });
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toEqual(body);
    expect(JSON.parse(text(r))).toEqual(body);
  });
});
