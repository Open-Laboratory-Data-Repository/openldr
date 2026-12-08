// `openldr mcp`: an MCP server over stdio on the caller's machine (spec section Goals 1).
//
// Each run_command starts the caller's own `openldr` again as a child process, with the words the
// AI gave. So an app command goes to the server through run-through-app.ts exactly as if the caller
// had typed it, under the sign-in from `openldr login`. Nothing here talks to the network itself.
//
// Standard output is the MCP channel. Nothing else may write to it while the server runs.

import { spawn } from 'node:child_process';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { CommandEntry } from '../command-list';
import { quietNodeArgs } from '../quiet-warnings';
import { runningVersion } from '../update';
import { registerOpenldrTools, type RunResult } from './tools';

/** How to start this CLI again. By default the same file and Node flags this process was started with. */
export interface ChildStart { entry: string; nodeArgs: string[] }

function defaultChild(): ChildStart {
  // The command tree loads WASI, which warns on standard error at start. The AI does not need it.
  return { entry: process.argv[1]!, nodeArgs: [...process.execArgv, ...quietNodeArgs()] };
}

export function runChild(
  path: string,
  args: string[],
  opts: Partial<ChildStart> & { spawnImpl?: typeof spawn } = {},
): Promise<RunResult> {
  const fallback = opts.entry === undefined || opts.nodeArgs === undefined ? defaultChild() : null;
  const entry = opts.entry ?? fallback!.entry;
  const nodeArgs = opts.nodeArgs ?? fallback!.nodeArgs;
  const start = opts.spawnImpl ?? spawn;
  return new Promise((resolve, reject) => {
    // No standard input: a command that would ask a question cannot wait for an answer.
    // OPENLDR_VIA_MCP lets the command say that a refused handed-in session needs an AI app restart.
    const child = start(process.execPath, [...nodeArgs, entry, ...path.split(' '), ...args], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, OPENLDR_VIA_MCP: '1' } });
    let stdout = '';
    let stderr = '';
    // Decode as one stream, so a character split across two chunks stays whole.
    child.stdout!.setEncoding('utf8');
    child.stderr!.setEncoding('utf8');
    child.stdout!.on('data', (s: string) => { stdout += s; });
    child.stderr!.on('data', (s: string) => { stderr += s; });
    child.on('error', reject);
    child.on('close', (code: number | null) => { resolve({ exitCode: code ?? 1, stdout, stderr, truncated: false }); });
  });
}

/** `list` is the command list of the program that runs `mcp` (program.ts passes listCommands(program)). */
export async function startLaptopMcp(io: { list: CommandEntry[]; transport?: Transport; child?: ChildStart }): Promise<void> {
  const { list } = io;
  const server = new McpServer({ name: 'openldr', version: runningVersion() });
  registerOpenldrTools(server, {
    mode: 'laptop',
    list: async () => list,
    run: (path, args) => runChild(path, args, io.child ?? {}),
  });
  await server.connect(io.transport ?? new StdioServerTransport());
}
