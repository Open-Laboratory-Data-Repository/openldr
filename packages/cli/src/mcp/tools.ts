// The three MCP tools both versions offer: `openldr mcp` on the caller's machine and `/api/mcp` on
// the server (spec docs/superpowers/specs/2026-12-07-openldr-mcp-design.md). Every refusal lives
// here, so the two cannot disagree.
//
// The server imports this file, so it may import only command-meta, types, zod and the MCP SDK.
// Never program.ts: that pulls in the whole CLI.
//
// These checks only save the AI a wasted call and give it a plain reason. They are not the
// security line. On the server, /api/cli/run checks the caller's permission and the served guard
// (served.ts) refuses paths and local forms, whatever this file lets through.

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { COMMAND_META } from '../command-meta';
import type { CommandEntry } from '../command-list';

export type { CommandEntry };

export type McpMode = 'laptop' | 'server';

/** `refused` is set when the command never started: the server refused it, with the text the CLI
 *  would print. It is not a run that failed, so it reaches the AI as an error, not as an exit code. */
export interface RunResult { exitCode: number; stdout: string; stderr: string; truncated: boolean; refused?: string }

/** The most characters of one stream a tool result carries. */
export const OUTPUT_LIMIT = 200_000;

/** Commands no MCP caller gets: the sign-in ones (MCP uses the sign-in that exists) and itself. */
const HIDDEN = new Set(['login', 'logout', 'mcp']);

export function offered(entry: CommandEntry, mode: McpMode): boolean {
  if (HIDDEN.has(entry.path)) return false;
  if (entry.kind === 'app') return true;
  return entry.kind === 'local' && mode === 'laptop';
}

export function searchCommands(list: CommandEntry[], query: string, mode: McpMode): Pick<CommandEntry, 'path' | 'description' | 'kind' | 'destructive'>[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return list
    .filter((e) => offered(e, mode))
    .filter((e) => {
      const hay = `${e.path} ${e.description}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .map(({ path, description, kind, destructive }) => ({ path, description, kind, destructive }));
}

export function describeCommand(list: CommandEntry[], path: string, mode: McpMode): CommandEntry | null {
  const found = list.find((e) => e.path === path);
  return found && offered(found, mode) ? found : null;
}

/** True when this call names a file or folder the command reads or writes. */
function namesFile(entry: CommandEntry, args: string[]): boolean {
  const marks = Object.hasOwn(COMMAND_META, entry.path) ? COMMAND_META[entry.path]!.paths ?? [] : [];
  return marks.some((mark) => {
    if (mark.target.startsWith('--')) return args.some((a) => a === mark.target || a.startsWith(`${mark.target}=`));
    // A required positional is always given. An optional one is left to the served guard.
    return entry.arguments.some((a) => a.name === mark.target && a.required);
  });
}

export function refuseRun(list: CommandEntry[], call: { path: string; args: string[]; confirm: boolean }, mode: McpMode): string | null {
  const entry = list.find((e) => e.path === call.path);
  if (!entry || HIDDEN.has(entry.path)) return `Unknown command: ${call.path}. Use search_commands to find it.`;
  if (entry.kind === 'recovery') return `${call.path} works on the database itself. Run it by hand on the server.`;
  if (entry.kind === 'local' && mode === 'server') return `${call.path} runs on your own machine. Use openldr mcp on your laptop.`;
  if (entry.destructive && !call.confirm) return `${call.path} changes or removes data. Call again with confirm: true if the user asked for it.`;
  if (mode === 'server' && namesFile(entry, call.args)) return `${call.path} with a file runs only from openldr mcp on your laptop.`;
  return null;
}

/** The first `max` UTF-16 units of `text`, one fewer when the cut would split a surrogate pair, so
 *  no half character is left at the end. Both versions cut output with this. */
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

export function capOutput(text: string): { text: string; cut: boolean } {
  return text.length > OUTPUT_LIMIT ? { text: cutText(text, OUTPUT_LIMIT), cut: true } : { text, cut: false };
}

const asText = (value: unknown) => ({ content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value) }] });
const refused = (message: string) => ({ ...asText(message), isError: true });

export function registerOpenldrTools(
  server: McpServer,
  deps: { mode: McpMode; list(): Promise<CommandEntry[]>; run(path: string, args: string[]): Promise<RunResult> },
): void {
  const where = deps.mode === 'server' ? 'on this OpenLDR server' : 'through your openldr sign-in';

  server.registerTool('search_commands', {
    description: `Find OpenLDR CLI commands you can run ${where}. Every word must appear in the command's path or description.`,
    inputSchema: { query: z.string().describe('Words to look for, such as "role create" or "user key"') },
  }, async ({ query }) => asText(searchCommands(await deps.list(), query, deps.mode)));

  server.registerTool('describe_command', {
    description: 'Show one command in full: its arguments, options, the permission it needs and whether it is destructive (removes data, overwrites it with no way back, or cuts off access).',
    inputSchema: { path: z.string().describe('The command path, such as "roles create"') },
  }, async ({ path }) => {
    const found = describeCommand(await deps.list(), path, deps.mode);
    return found ? asText(found) : refused(`Unknown command: ${path}. Use search_commands to find it.`);
  });

  server.registerTool('run_command', {
    description: `Run one OpenLDR CLI command ${where}, as the signed-in account. Returns its exit code and output. A destructive command (one that removes data, overwrites it with no way back, or cuts off access) needs confirm: true; set it only when the user asked for that change. Other commands need no confirm.`,
    inputSchema: {
      path: z.string().describe('The command path, such as "roles create"'),
      args: z.array(z.string()).optional().describe('The words after the path, such as ["demo-viewer", "--description", "Views dashboards"]'),
      confirm: z.boolean().optional().describe('True when the user asked for a change that removes data or access'),
    },
  }, async ({ path, args = [], confirm = false }) => {
    const why = refuseRun(await deps.list(), { path, args, confirm }, deps.mode);
    if (why) return refused(why);
    const result = await deps.run(path, args);
    if (result.refused !== undefined) return refused(result.refused);
    const out = capOutput(result.stdout);
    const err = capOutput(result.stderr);
    return asText({ exitCode: result.exitCode, stdout: out.text, stderr: err.text, truncated: result.truncated || out.cut || err.cut });
  });
}
