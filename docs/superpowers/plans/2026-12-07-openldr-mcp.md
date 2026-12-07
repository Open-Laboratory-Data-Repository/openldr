# OpenLDR MCP server Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let an AI client run OpenLDR CLI commands through MCP, from the operator's laptop (`openldr mcp`, stdio) and from each install (`/api/mcp`, HTTP with an access key).

**Architecture:** One shared module in `@openldr/cli` defines the three tools and every refusal. The laptop version starts a child `openldr` process per call, so `run-through-app.ts` stays the only path to the server. The server version reads the command list once from `openldr commands --json` and runs each call by sending start and go frames to its own `/api/cli/run` with `app.inject`, so the permission check, the served guard and the audit row are the existing ones.

**Tech Stack:** TypeScript, commander, Fastify, `@modelcontextprotocol/sdk` (new dependency), vitest.

**Spec:** `docs/superpowers/specs/2026-12-07-openldr-mcp-design.md`

## Global Constraints

- Tools are exactly `search_commands`, `describe_command`, `run_command`.
- `run_command` input: `{ path: string; args?: string[]; confirm?: boolean }`. `path` is the command path as `openldr commands` prints it (`user create`). `args` are the words after it.
- `run_command` result: text content holding JSON `{ exitCode: number; stdout: string; stderr: string; truncated: boolean }`. A refusal is `isError: true` with one plain sentence.
- Neither version offers `recovery` commands. The server version offers `app` commands only. The laptop version offers `app` and `local`, and hides `login`, `logout` and `mcp`.
- A destructive command (`COMMAND_META[path].destructive`) without `confirm: true` is refused. The MCP never adds `--force` or any other flag.
- Log only the command path, never arguments or output (`cli-routes.ts:11`).
- No em dashes in docs or messages. Docs in en, fr and pt.
- No `Co-Authored-By` trailers (AGENTS.md section 9).
- Gate: `pnpm turbo run test --force --concurrency=2 --continue` and `pnpm turbo run typecheck --force --concurrency=2`. Never pipe turbo through `tail`.

## Review Focus

1. **An app command whose server permission check refuses.** The AI must get the same text the CLI prints (`insufficient capability` and the key), not a generic MCP error. Pinned in Task 3, `run_command passes a 403 refusal through`.
2. **Large output** such as `patients list` or `terminology term list`. The result is cut at 200,000 characters per stream with `truncated: true`, and the client never hangs. Pinned in Task 1 and Task 3.
3. **A `local` or `recovery` path sent to the server version.** It is refused before any frame is sent. Pinned in Task 3.
4. **A command that waits for input on the laptop.** The child gets `stdin: 'ignore'`, so it cannot hang waiting. Pinned in Task 2, `child gets no stdin`.
5. **A call naming a file on the server version.** Refused with the laptop message for option marks. A positional mark goes to the served guard, and its refusal reaches the AI as text. Pinned in Task 1 and Task 3.

---

### Task 1: Shared tool module

**Files:**
- Create: `packages/cli/src/mcp/tools.ts`
- Test: `packages/cli/src/mcp/tools.test.ts`
- Modify: `packages/cli/package.json` (add the `"./mcp": "./src/mcp/tools.ts"` export, and `@modelcontextprotocol/sdk` to dependencies)

`tools.ts` may import only `../command-meta`, type-only `../command-list` (`CommandEntry`), `zod` if the SDK needs it, and the SDK. It must not import `program.ts`, because the server imports it.

**Interfaces:**
- Produces:
  - `type McpMode = 'laptop' | 'server'`
  - `interface RunResult { exitCode: number; stdout: string; stderr: string; truncated: boolean }`
  - `const OUTPUT_LIMIT = 200_000`
  - `function offered(entry: CommandEntry, mode: McpMode): boolean`
  - `function searchCommands(list: CommandEntry[], query: string, mode: McpMode): Pick<CommandEntry, 'path' | 'description' | 'kind' | 'destructive'>[]`
  - `function describeCommand(list: CommandEntry[], path: string, mode: McpMode): CommandEntry | null`
  - `function refuseRun(list: CommandEntry[], call: { path: string; args: string[]; confirm: boolean }, mode: McpMode): string | null`
  - `function capOutput(text: string): { text: string; cut: boolean }`
  - `function registerOpenldrTools(server: McpServer, deps: { mode: McpMode; list(): Promise<CommandEntry[]>; run(path: string, args: string[]): Promise<RunResult> }): void`

- [ ] **Step 1: Write the failing tests** in `tools.test.ts`, with a small hand-made `CommandEntry[]`:
  - `offered`: `app` in both modes; `local` laptop only; `recovery` in neither; `login`, `logout`, `mcp` in neither.
  - `searchCommands('role', 'server')` returns `roles create` and not a `local` or `recovery` entry. Matching is case-insensitive over every word of the query in path plus description.
  - `describeCommand` returns null for an unknown path and for a path not offered in that mode.
  - `refuseRun`:
    - unknown path gives `Unknown command: <path>. Use search_commands to find it.`
    - recovery gives `<path> works on the database itself. Run it by hand on the server.`
    - `local` in server mode gives `<path> runs on your own machine. Use openldr mcp on your laptop.`
    - destructive without confirm gives `<path> changes or removes data. Call again with confirm: true if the user asked for it.`
    - server mode, option path mark used (`test-catalog export --out x.csv` and `--out=x.csv`) gives `<path> with a file runs only from openldr mcp on your laptop.`
    - server mode, required positional path mark (`trust add`) gives the same message.
    - the same option-mark call in laptop mode returns null.
  - `capOutput` with 200,001 characters returns 200,000 and `cut: true`.
- [ ] **Step 2: Run, expect FAIL** with `pnpm --filter @openldr/cli exec vitest run src/mcp/tools.test.ts`. The module is not found.
- [ ] **Step 3: Implement `tools.ts`.**
  - Path marks come from `COMMAND_META[path].paths`.
  - An option mark (target starts with `--`) is used when an arg equals the target or starts with `${target}=`.
  - A positional mark counts only when that argument is required in the entry's `arguments`. Optional positionals and `localWhen` are left to the served guard (`packages/cli/src/served.ts:241`, `:259`).
  - `registerOpenldrTools` registers the three tools with zod input schemas. `run_command` calls `refuseRun` first, then `deps.run`, then `capOutput` on each stream.
- [ ] **Step 4: Run, expect PASS** with the same command.
- [ ] **Step 5: Commit**: `git commit -m "feat(cli): shared MCP tools over the command list"`.

### Task 2: Laptop server, `openldr mcp`

**Files:**
- Create: `packages/cli/src/mcp/laptop.ts`
- Test: `packages/cli/src/mcp/laptop.test.ts`
- Modify: `packages/cli/src/program.ts` (register `mcp`), `packages/cli/src/command-meta.ts` (add `'mcp': { kind: 'local' }`)

**Interfaces:**
- Consumes: `registerOpenldrTools`, `RunResult` from Task 1; `listCommands(buildProgram())` from `command-list.ts`.
- Produces:
  - `function runChild(path: string, args: string[], spawnImpl?: typeof spawn): Promise<RunResult>`
  - `function startLaptopMcp(io?: { transport?: Transport }): Promise<void>`

- [ ] **Step 1: Write the failing tests:**
  - `lists three tools`: connect an SDK `Client` over `InMemoryTransport.createLinkedPair()` and expect the tool names.
  - `runs a local command`: `run_command { path: 'commands', args: ['--json'] }` gives exit code 0 and stdout that parses as JSON.
  - `refuses a recovery command`: `db reset` gives `isError` and the recovery message.
  - `child gets no stdin`: `runChild` with a fake `spawnImpl` is called with `stdio: ['ignore', 'pipe', 'pipe']` and args `[...process.execArgv, process.argv[1], 'user', 'list']`.
- [ ] **Step 2: Run, expect FAIL** with `pnpm --filter @openldr/cli exec vitest run src/mcp/laptop.test.ts`.
- [ ] **Step 3: Implement.**
  - `runChild` uses `spawn(process.execPath, [...process.execArgv, process.argv[1], ...path.split(' '), ...args], { stdio: ['ignore', 'pipe', 'pipe'], env: process.env })`. It collects both streams and resolves on `close` with the exit code (a signal gives 1).
  - `startLaptopMcp` builds the command list once, makes an `McpServer` named `openldr`, calls `registerOpenldrTools` with `mode: 'laptop'`, and connects a `StdioServerTransport` unless one is given.
  - The `mcp` command writes nothing to stdout itself, because stdout is the MCP channel.
- [ ] **Step 4: Run, expect PASS.** Then run `pnpm --filter @openldr/cli exec vitest run src/command-meta.test.ts src/command-list.test.ts`, which must stay green with the new `mcp` entry.
- [ ] **Step 5: Commit**: `git commit -m "feat(cli): openldr mcp runs an MCP server over stdio"`.

### Task 3: Server route, `/api/mcp`

**Files:**
- Create: `apps/server/src/mcp-routes.ts`
- Test: `apps/server/src/mcp-routes.test.ts` (copy the app and auth set-up from `apps/server/src/cli-routes.test.ts`)
- Modify: `apps/server/src/app.ts:271` (call `registerMcpRoutes(app, ctx)` after `registerCliRoutes`), `apps/server/package.json` (add the SDK)

**Interfaces:**
- Consumes: `registerOpenldrTools`, `RunResult` from `@openldr/cli/mcp`; `resolveCliEntry` (`cli-runner.ts:56`); `readAppVersion` (`version.ts:10`); `encodeFrame`, `decodeFrames`, `ServerFrame` from `@openldr/cli/wire`.
- Produces:
  - `function registerMcpRoutes(app: FastifyInstance, ctx: { cfg: ...; logger: Logger }, opts?: { list?: () => Promise<CommandEntry[]> }): void`
  - `function loadCommandList(entry: string): Promise<CommandEntry[]>` (runs `process.execPath [entry, 'commands', '--json']` once and caches the parsed result)
  - `function runThroughCliRoute(app: FastifyInstance, authorization: string, path: string, args: string[]): Promise<RunResult>`

- [ ] **Step 1: Write the failing route tests:**
  - `POST /api/mcp` with no Authorization gives 401 and starts nothing.
  - With a valid key, `tools/list` gives the three tools.
  - `run_command passes a 403 refusal through`: a key whose user lacks `users.manage` calls `user create`. The result is `isError` and its text holds `insufficient capability` and `users.manage`.
  - `run_command` for `db reset` and for `commands` is refused, and `/api/cli/run` is never reached. Spy on the injected runner.
  - `run_command` for `roles delete` without confirm is refused, and the runner is not called.
  - `run_command` for `test-catalog export --out x.csv` gives the laptop message.
  - A runner that writes 300,000 characters gives `truncated: true` and 200,000 characters.
- [ ] **Step 2: Run, expect FAIL** with `pnpm --filter @openldr/server exec vitest run src/mcp-routes.test.ts`.
- [ ] **Step 3: Implement.**
  - The route is `POST /api/mcp`, with `compress: false`. Without `req.user` it returns 401 JSON.
  - Otherwise it uses the SDK's Streamable HTTP transport in stateless mode (`sessionIdGenerator: undefined`), with one `McpServer` per request and `reply.hijack()` before handing over `req.raw` and `reply.raw`. `GET` and `DELETE` on `/api/mcp` return 405.
  - `runThroughCliRoute` calls `app.inject({ method: 'POST', url: '/api/cli/run', headers: { authorization, 'content-type': 'application/x-ndjson' }, payload: encodeFrame(start) + encodeFrame({ t: 'go' }) })`.
    - `start` is `{ t: 'start', version: readAppVersion(), path, argv: [...path.split(' '), ...args], inputs: [], outputs: [] }`.
    - A non-200 answer becomes `{ exitCode: 1, stderr: <its error and capability>, stdout: '' }`.
    - A 200 answer is read with `decodeFrames`: `out` and `err` are added up, `exit` gives the code, and `error` is added to stderr.
  - Log the path only.
- [ ] **Step 4: Run, expect PASS.** Then run `pnpm --filter @openldr/server lint`, which must be clean (the `reply.send` rule).
- [ ] **Step 5: Commit**: `git commit -m "feat(server): /api/mcp runs CLI commands for a signed-in key"`.

### Task 4: Docs in three languages

**Files:**
- Create: `apps/web/src/docs/0.1.8/{en,fr,pt}/ai-access.md` (sibling to copy: `cli-access.md`)
- Modify: `apps/web/src/docs/content.ts:86` (`children: ['cli-access', 'ai-access']`), plus titles wherever `cli-access` has them
- Modify: `apps/studio/src/docs/0.1.8/{en,fr,pt}/users.md`, section "Make an access key for an AI" (line 248 in en)

- [ ] **Step 1: Write `ai-access.md` (en):**
  - what MCP is, in one line
  - the laptop setup with a `claude mcp add openldr -- openldr mcp` example, plus Codex and Claude Desktop config snippets
  - the server setup: `https://<host>/api/mcp` with `Authorization: Bearer <key>`
  - the three tools
  - what is refused and why: recovery commands, files on the server version, destructive commands without confirm
  - the secrets warning: `user create` and `user key create` print a password or key into the AI conversation
  - pairing with a Playwright MCP for the browser, with `--ignore-https-errors` for a self-signed install
  - the limit that Claude.ai's connector screen needs OAuth, which is not offered yet

  Then write the fr and pt versions with the same headings and the same commands.
- [ ] **Step 2: Add one paragraph to each `users.md`** in the access-key section: the key also works for `/api/mcp`, with a pointer to the web page.
- [ ] **Step 3: Run the docs tests** with `pnpm --filter @openldr/web exec vitest run src/docs` and `pnpm --filter @openldr/studio exec vitest run src/docs`. Both must pass, with no raw `{keys}` or missing-language failures.
- [ ] **Step 4: Commit**: `git commit -m "docs: AI access through MCP in en, fr and pt"`.

### Task 5: Gate and live check

- [ ] **Step 1: Full gate.** Run `pnpm turbo run test --force --concurrency=2 --continue > /tmp/claude-1000/s/016872210594/scratchpad/gate-test.txt 2>&1; echo exit=$?` and the typecheck the same way. Both must exit 0. On a failure, grep for `Test timed out`, `out of memory` and `VirtualAlloc` before calling it a regression.
- [ ] **Step 2: Laptop live check against the dev stack on port 3000.** Add `openldr mcp` from this branch to a Claude Code session with a Playwright MCP. Ask: "create role demo-viewer with dashboard view only, create user demo1 with it, then open Studio and sign in as demo1".
  - Record the commands it ran and a screenshot of demo1's Studio.
  - Remove `demo1` and `demo-viewer` afterwards, per AGENTS.md section 7.
- [ ] **Step 3: Server check.** The dev stack runs the main checkout, so `/api/mcp` exists there only after the merge. Tell the operator this before merging. After the merge, repeat Step 2's role and user steps through `/api/mcp` with an access key, using curl or a client. If this is not done, write HONEST NON-PROOF and say what would prove it.
- [ ] **Step 4: Changelog.** After merging to `main`, run `pnpm make:changelog` and commit `apps/web/src/landing/changelog.json`.
