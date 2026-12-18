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

/** `refused` holds the CLI message when the server rejects a command before it starts. */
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

/** The most rows one search returns, so one search cannot fill a small model's context. */
export const SEARCH_LIMIT = 12;

/** Words that say nothing about which command is meant. */
const STOP_WORDS = new Set(['a', 'an', 'the', 'my', 'me', 'i', 'to', 'of', 'for', 'in', 'on', 'and', 'or', 'is', 'do', 'how']);
const wordsOf = (text: string): string[] => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** The same word, or one is the other's plural: "users" finds "user". */
const sameWord = (a: string, b: string): boolean => a === b || `${a}s` === b || `${b}s` === a;

/**
 * Commands that fit a query, best first. A command is kept when at least one word of the query is
 * a word of its path or description; it need not have them all, so an ordinary phrase with a word
 * no command uses ("create a user account") still finds its command. A word in the path counts
 * three times a word in the description. A query that names a path's words exactly, in any order,
 * comes first.
 */
export function searchCommands(list: CommandEntry[], query: string, mode: McpMode): Pick<CommandEntry, 'path' | 'description' | 'kind' | 'destructive'>[] {
  return rankCommands(list, query, mode).slice(0, query.trim() ? SEARCH_LIMIT : undefined);
}

/** Every command that fits the query, best first, not cut. The tool uses it to say when it cut. */
export function rankCommands(list: CommandEntry[], query: string, mode: McpMode): Pick<CommandEntry, 'path' | 'description' | 'kind' | 'destructive'>[] {
  const typed = wordsOf(query);
  // No words at all asks for the whole list, as before. It is the one answer that is not cut.
  if (typed.length === 0) return list.filter((e) => offered(e, mode)).map(({ path, description, kind, destructive }) => ({ path, description, kind, destructive }));
  const words = [...new Set(typed.filter((w) => !STOP_WORDS.has(w)))];
  // "who am i" names the command `whoami`.
  const joined = typed.length > 1 ? typed.join('') : '';
  if (words.length === 0 && !joined) return [];
  return list
    .filter((e) => offered(e, mode))
    .map((e, order) => {
      const inPath = wordsOf(e.path);
      const inText = wordsOf(e.description);
      let score = 0;
      const used = new Set<string>();
      let found = 0;
      for (const w of words) {
        // A start of a path word counts from four letters on: "term" finds "terminology", "i" finds nothing.
        const hit = inPath.find((p) => sameWord(w, p) || (w.length >= 4 && p.startsWith(w)));
        if (hit) { score += 3; used.add(hit); found += 1; } else if (inText.some((t) => sameWord(w, t))) { score += 1; found += 1; }
      }
      // Every word found somewhere: "value set codes" is what `terminology expand` says it does, though
      // its name holds none of those words (row E7). One shared word in a name must not beat that.
      if (words.length >= 2 && found === words.length) {
        score += 4;
        // When the query names a group, prefer its command. "disable user" names the user group,
        // while "disable user on site" needs the command under sync.
        if (inPath[0] && used.has(inPath[0])) score += 3;
      }
      const left = inPath.length - used.size;
      if (score > 0 && left === 0 && used.size === words.length) score += 1000;
      if (joined && inPath.includes(joined)) score += 1000;
      return { e, order, score, left };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.left - b.left || a.order - b.order)
    .map(({ e: { path, description, kind, destructive } }) => ({ path, description, kind, destructive }));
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
  // A small model puts the program's own file in path (row G1). Say what path takes.
  if (!entry && /[/\\]/.test(call.path)) return `Unknown command: ${call.path}. path takes a command name such as "facilities add", not a program file, and args holds only its options. Use search_commands to find it.`;
  if (!entry || HIDDEN.has(entry.path)) return `Unknown command: ${call.path}. Use search_commands to find it.`;
  // It also sends a whole command line as one item of args (row M4). An option inside an item is never
  // meant: show the call split into words.
  if (call.args.some((a) => /\s--?[a-z]/i.test(a))) {
    const split = call.args.flatMap((a) => (/\s--?[a-z]/i.test(a) ? a.trim().split(/\s+/) : [a]));
    return `Each word of the command line goes in its own item of args. Send args as ${JSON.stringify(split)}.`;
  }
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

const textBlock = (value: unknown) => ({ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value) });
const asText = (value: unknown) => ({ content: [textBlock(value)] });
const refused = (message: string) => ({ ...asText(message), structuredContent: { refused: message }, isError: true });

export function registerOpenldrTools(
  server: McpServer,
  deps: { mode: McpMode; list(): Promise<CommandEntry[]>; run(path: string, args: string[]): Promise<RunResult> },
): void {
  const where = deps.mode === 'server' ? 'on this OpenLDR server' : 'through your openldr sign-in';

  server.registerTool('search_commands', {
    description: `Find OpenLDR CLI commands you can run ${where}. A search with words ranks up to ${SEARCH_LIMIT} matches and gives the first match's arguments, options, and permissions. Use plain words for what you want to do.`,
    inputSchema: { query: z.string().describe('Words to look for, such as "role create" or "user key"') },
  }, async ({ query }) => {
    const list = await deps.list();
    const all = rankCommands(list, query, deps.mode);
    const shown = all.slice(0, query.trim() ? SEARCH_LIMIT : undefined);
    const out = asText(shown);
    // A small model takes a short list as the whole truth, so a cut list says it is cut.
    // login and logout are kept from this connection on purpose, so a search for them finds nothing
    // and a small model tries user end-sessions instead (row S4). Say where they are.
    const words = wordsOf(query);
    const authHelp = words.some((w) => w === 'login' || w === 'logout' || w === 'signin' || w === 'signout') || /\bsign\s*(in|out)\b|\blog\s*(in|out)\b/i.test(query);
    if (authHelp) {
      out.content.push({ type: 'text', text: 'Signing in and out is not a command here. Run openldr login or openldr logout in a terminal; this connection keeps the sign-in it started with.' });
    }
    const passwordResetHelp = words.includes('reset')
      && words.some((w) => sameWord(w, 'password'))
      && !words.some((w) => w === 'sync' || w === 'remote' || sameWord(w, 'site'));
    if (passwordResetHelp) {
      out.content.push(textBlock("In Studio, open Users and choose Reset password from the user's row menu. The sync job resets a password at a remote site."));
    }
    if (shown.length < all.length) out.content.push({ type: 'text', text: `Showing the best ${shown.length} of ${all.length} matching commands. Add words to narrow the search.` });
    const first = shown[0];
    const bestMatch = first && words.length > 0 && !authHelp && !passwordResetHelp ? describeCommand(list, first.path, deps.mode) : null;
    if (bestMatch) out.content.push(textBlock(bestMatch));
    return { ...out, structuredContent: { matches: shown, bestMatch } };
  });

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
    const body = {
      exitCode: result.exitCode,
      stdout: out.text,
      stderr: err.text,
      truncated: result.truncated || out.cut || err.cut,
    };
    return { ...asText(body), structuredContent: body, isError: body.exitCode !== 0 };
  });
}
