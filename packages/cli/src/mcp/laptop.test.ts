import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { buildProgram } from '../program';
import { listCommands } from '../command-list';
import { runChild, startLaptopMcp } from './laptop';
import type { RunResult } from './tools';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), '..', 'index.ts');
const TSX = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
const FROM_SOURCE = { entry: ENTRY, nodeArgs: ['--import', TSX] };

async function connect() {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await startLaptopMcp({ list: listCommands(buildProgram()), transport: a, child: FROM_SOURCE });
  const client = new Client({ name: 'test', version: 'test' });
  await client.connect(b);
  return client;
}
const text = (r: unknown) => ((r as { content: { text: string }[] }).content[0]!.text);

describe('openldr mcp on the laptop', () => {
  it('lists three tools', async () => {
    const client = await connect();
    expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual(['describe_command', 'run_command', 'search_commands']);
  });

  it('runs a local command in a child process', async () => {
    const client = await connect();
    const r = await client.callTool({ name: 'run_command', arguments: { path: 'commands', args: ['--json'] } });
    const body = JSON.parse(text(r)) as RunResult;
    expect(body.exitCode).toBe(0);
    expect(Array.isArray(JSON.parse(body.stdout))).toBe(true);
  }, 60_000);

  it('refuses a recovery command', async () => {
    const client = await connect();
    const r = await client.callTool({ name: 'run_command', arguments: { path: 'db reset', args: [], confirm: true } });
    expect(r.isError).toBe(true);
    expect(text(r)).toBe('db reset works on the database itself. Run it by hand on the server.');
  });

  it('hides login, logout and mcp from search', async () => {
    const client = await connect();
    const paths = (JSON.parse(text(await client.callTool({ name: 'search_commands', arguments: { query: '' } }))) as { path: string }[]).map((r) => r.path);
    expect(paths).toContain('whoami');
    for (const p of ['login', 'logout', 'mcp', 'db reset']) expect(paths).not.toContain(p);
  });
});

describe('runChild', () => {
  it('child gets no stdin and the command words after the entry', async () => {
    const seen: { file: string; args: readonly string[]; opts: { stdio: unknown; env?: NodeJS.ProcessEnv } }[] = [];
    const fake = ((file: string, args: readonly string[], opts: { stdio: unknown; env?: NodeJS.ProcessEnv }) => {
      seen.push({ file, args, opts });
      const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
      setImmediate(() => {
        child.stdout.end('out');
        child.stderr.end('err');
        child.emit('close', 3, null);
      });
      return child;
    }) as unknown as typeof spawn;
    const r = await runChild('user list', ['--json'], { spawnImpl: fake, entry: '/x/openldr.js', nodeArgs: ['--flag'] });
    expect(r).toEqual({ exitCode: 3, stdout: 'out', stderr: 'err', truncated: false });
    expect(seen[0]!.file).toBe(process.execPath);
    expect(seen[0]!.args).toEqual(['--flag', '/x/openldr.js', 'user', 'list', '--json']);
    expect(seen[0]!.opts.stdio).toEqual(['ignore', 'pipe', 'pipe']);
    // The child knows it runs for the MCP server, and keeps the rest of this process's variables.
    expect(seen[0]!.opts.env?.OPENLDR_VIA_MCP).toBe('1');
    expect(seen[0]!.opts.env?.PATH).toBe(process.env.PATH);
  });

  it('keeps a character split across two chunks whole', async () => {
    const e = Buffer.from('é');
    const fake = (() => {
      const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
      setImmediate(() => {
        child.stdout.write(e.subarray(0, 1));
        child.stderr.write(e.subarray(0, 1));
        setTimeout(() => {
          child.stdout.end(e.subarray(1));
          child.stderr.end(e.subarray(1));
          setImmediate(() => child.emit('close', 0, null));
        }, 20);
      });
      return child;
    }) as unknown as typeof spawn;
    const r = await runChild('user list', [], { spawnImpl: fake, entry: 'e', nodeArgs: [] });
    expect(r.stdout).toBe('é');
    expect(r.stderr).toBe('é');
  });

  it('gives exit code 1 when the child ends on a signal', async () => {
    const fake = (() => {
      const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
      setImmediate(() => { child.stdout.end(); child.stderr.end(); child.emit('close', null, 'SIGTERM'); });
      return child;
    }) as unknown as typeof spawn;
    expect((await runChild('user list', [], { spawnImpl: fake, entry: 'e', nodeArgs: [] })).exitCode).toBe(1);
  });
});
