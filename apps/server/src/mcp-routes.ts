// POST /api/mcp: an MCP server over HTTP for a signed-in caller, usually an AI client holding an
// access key (spec docs/superpowers/specs/2026-12-07-openldr-mcp-design.md, Goals 2).
//
// It adds no command logic and no permission check of its own. The tools come from
// @openldr/cli/mcp, the same module `openldr mcp` uses. Each run_command is sent to this server's
// own POST /api/cli/run with app.inject, in process, carrying the caller's own credential header. So
// the sign-in, the capability check, the served guard, the run slots and the audit row are exactly
// those of a CLI run.
//
// Stateless: one MCP server per request, no session id. Only the command path is ever logged.

import { execFile } from 'node:child_process';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Logger } from '@openldr/core';
import { OUTPUT_LIMIT, registerOpenldrTools, type CommandEntry, type RunResult } from '@openldr/cli/mcp';
import { decodeFrames, encodeFrame, serverRefusalText, type ClientFrame, type ServerFrame } from '@openldr/cli/wire';
import { resolveCliEntry } from './cli-runner';
import { readAppVersion } from './version';

export interface McpRouteContext {
  /** Only CLI_ENTRY is read; the rest of the server's config may come along. */
  cfg: { CLI_ENTRY?: string; [key: string]: unknown };
  logger: Logger;
}

export interface McpRouteOptions {
  /** The command list. Defaults to the CLI entry's own `commands --json`, read once. */
  list?: () => Promise<CommandEntry[]>;
  /** The version put in each start frame. Must be the one /api/cli/run checks. */
  version?: string;
  /** The request headers that carry the caller's credential to /api/cli/run. */
  forwardHeaders?: readonly string[];
}

const DEFAULT_FORWARD = ['authorization', 'cookie'] as const;

/** Runs `<entry> commands --json` (a local command: no database, no server) and parses the list. */
export function loadCommandList(entry: string): Promise<CommandEntry[]> {
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      ['--disable-warning=ExperimentalWarning', entry, 'commands', '--json'],
      { env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', OPENLDR_SKIP_ENV_FILE: 'true' }, maxBuffer: 16 * 1024 * 1024, timeout: 60_000 },
      (err, stdout) => {
        if (err) { reject(new Error('The CLI command list could not be read.')); return; }
        try {
          const list = JSON.parse(stdout) as unknown;
          if (!Array.isArray(list)) throw new Error('not a list');
          resolve(list as CommandEntry[]);
        } catch {
          reject(new Error('The CLI command list could not be read.'));
        }
      },
    );
  });
}

/** Adds bytes to one stream's buffer, up to OUTPUT_LIMIT bytes. True when some were dropped. */
function keep(into: Buffer[], size: { n: number }, buf: Buffer): boolean {
  const room = OUTPUT_LIMIT - size.n;
  if (room <= 0) return buf.length > 0;
  const part = buf.length > room ? buf.subarray(0, room) : buf;
  into.push(part);
  size.n += part.length;
  return part.length < buf.length;
}

/** Sends one command to this server's own /api/cli/run and reads its answer. */
export async function runThroughCliRoute(
  app: FastifyInstance, headers: Record<string, string>, version: string, path: string, args: string[],
): Promise<RunResult> {
  const start: ClientFrame = { t: 'start', version, path, argv: [...path.split(' '), ...args], inputs: [], outputs: [] };
  const res = await app.inject({
    method: 'POST', url: '/api/cli/run',
    headers: { ...headers, 'content-type': 'application/x-ndjson' },
    payload: encodeFrame(start) + encodeFrame({ t: 'go' }),
    payloadAsStream: true,
  });
  const stream = res.stream();
  if (res.statusCode !== 200) {
    const parts: Buffer[] = [];
    let total = 0;
    for await (const chunk of stream) {
      if (total < 64 * 1024) parts.push(chunk as Buffer);
      total += (chunk as Buffer).length;
    }
    let body: Record<string, unknown> | null = null;
    try {
      const parsed = JSON.parse(Buffer.concat(parts).toString('utf8')) as unknown;
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
    } catch { /* not JSON: the status alone */ }
    return { exitCode: 1, stdout: '', stderr: '', truncated: false, refused: serverRefusalText(res.statusCode, body) };
  }
  const out: Buffer[] = [];
  const err: Buffer[] = [];
  const outSize = { n: 0 };
  const errSize = { n: 0 };
  let cut = false;
  let exitCode = 1;
  const notes: string[] = [];
  for await (const f of decodeFrames<ServerFrame>(stream as AsyncIterable<Uint8Array>)) {
    if (f.t === 'out') cut = keep(out, outSize, Buffer.from(f.d, 'base64')) || cut;
    else if (f.t === 'err') cut = keep(err, errSize, Buffer.from(f.d, 'base64')) || cut;
    else if (f.t === 'exit') {
      exitCode = f.code;
      if (f.stopped) notes.push('OpenLDR stopped while the command ran.\n');
    } else if (f.t === 'error') notes.push(`OpenLDR: ${f.message}\n`);
  }
  // Decoded once at the end, so a character split across two frames stays whole.
  const stderr = Buffer.concat(err).toString('utf8') + notes.join('');
  return { exitCode, stdout: Buffer.concat(out).toString('utf8'), stderr, truncated: cut };
}

export function registerMcpRoutes(app: FastifyInstance<any, any, any, any>, ctx: McpRouteContext, opts: McpRouteOptions = {}): void {
  const version = opts.version ?? readAppVersion();
  const forward = opts.forwardHeaders ?? DEFAULT_FORWARD;
  let cached: Promise<CommandEntry[]> | null = null;
  const list = opts.list ?? (() => {
    if (!cached) {
      const entry = resolveCliEntry(ctx.cfg.CLI_ENTRY);
      cached = entry ? loadCommandList(entry) : Promise.reject(new Error('The CLI entry file cannot be found. Set CLI_ENTRY to its path.'));
      // A failure is not kept, so the next request tries again.
      cached.catch(() => { cached = null; });
    }
    return cached;
  });

  const handle = async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.user) {
      reply.code(401);
      return reply.send({ error: 'authentication required' });
    }
    const headers: Record<string, string> = {};
    for (const name of forward) {
      const value = req.headers[name];
      if (typeof value === 'string') headers[name] = value;
    }
    const server = new McpServer({ name: 'openldr', version });
    registerOpenldrTools(server, {
      mode: 'server',
      list,
      run: (path, args) => {
        ctx.logger.info({ path }, 'mcp run_command');
        return runThroughCliRoute(app, headers, version, path, args);
      },
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    reply.hijack();
    reply.raw.on('close', () => { void transport.close(); void server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req.raw, reply.raw, req.body);
  };

  app.post('/api/mcp', { compress: false }, handle);
  const notAllowed = async (_req: FastifyRequest, reply: FastifyReply) => {
    reply.code(405);
    reply.header('allow', 'POST');
    return reply.send({ error: 'Use POST. This MCP server keeps no session.' });
  };
  app.get('/api/mcp', notAllowed);
  app.delete('/api/mcp', notAllowed);
}
