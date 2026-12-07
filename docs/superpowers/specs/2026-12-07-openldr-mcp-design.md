# OpenLDR MCP server: design

Date: 2026-12-07. Status: draft for the operator's approval.

## Why

The operator wants to run webinars and demos without typing and clicking through Studio. In a
webinar they want to say, in plain words to Claude or Codex, "make a role with these permissions
and give it to tech1", see it happen, then have the AI open Studio as tech1 to show the effect.
OpenLDR should also be easy for AI tools to work with in general.

The CLI already covers about half of the computer-use checklist
(`docs/testing/computer-use-checklist.md`): about 95 of 185 rows fully, about 30 in part. An MCP
server lets an AI client call that CLI directly.

## What exists today

- `openldr commands --json` lists every command: its path, arguments, options, where it runs
  (`app`, `recovery`, `local`), whether it is destructive, and the permission it needs. The list
  comes from `packages/cli/src/command-list.ts` and `packages/cli/src/command-meta.ts`.
- `app` commands run on the server through `POST /api/cli/run` (`apps/server/src/cli-routes.ts`).
  The server checks the caller's permission, runs one command in its own process, and records one
  audit row. The laptop CLI sends commands there with `packages/cli/src/client/run-through-app.ts`,
  using the sign-in from `openldr login`.
- The server accepts access keys as `Authorization: Bearer` (`apps/server/src/access-key-auth.ts`).
  `openldr user key create` makes one.
- No MCP code exists in the repo.

## Goals

1. `openldr mcp` runs an MCP server over stdio on the caller's machine. Claude Code, Codex and
   Claude Desktop can start it as a local server. It uses the caller's `openldr login`.
2. Each install also offers MCP over HTTP at `/api/mcp`, signed in with an access key as a Bearer
   header. An AI client on any machine can reach an install by its address.
3. Both offer the same three tools:
   - `search_commands`: find commands by words in their path or description. Returns path,
     description, kind and destructive for each match.
   - `describe_command`: one command's full help: arguments, options, kind, destructive, the
     permission it needs.
   - `run_command`: run one command with its arguments. Returns exit code, standard output and
     standard error. A destructive command needs `confirm: true`, or it is refused with a message
     saying so. The MCP adds no flags: if the command itself needs `--force`, the AI passes it.
4. Tools come from the command list at start. A new CLI command shows up in MCP with no MCP change.
5. Permission checks and audit are exactly those of `/api/cli/run`. The MCP adds no admin logic.
6. For the browser side of a demo, the AI uses an existing Playwright MCP. The docs show how to set
   the two up together, including a self-signed certificate on a local install.

## Non-goals

- No browser code in OpenLDR. Opening Studio and signing in as a user is the Playwright MCP's job.
- No OAuth sign-in for the server version in this slice. Claude.ai's own connector screen needs
  OAuth, so it cannot add an install yet. Claude Code, Codex and Claude Desktop take a Bearer key.
- No new CLI commands. Gaps (create a dashboard, design and publish a form, add a term, create a
  value set, add one test) stay on the list for later. A demo that needs them still uses Studio.
- No Studio page for MCP. The address is fixed and documented.

## Anti-goals

These would make it a failure even if it works:

- A second copy of any command's logic, or a second permission check that can disagree with the
  first.
- A way to run a command the caller's account could not run from the CLI.
- A destructive command running without the caller's AI client asking for it plainly.
- Secrets in logs. `/api/cli/run` logs only the command path; the MCP must do the same.

## Approaches considered

- **A. Three general tools plus an existing browser MCP.** Chosen by the operator. Reuses the
  CLI's checks, stays current by itself, adds no browser code.
- **B. One tool per command (271), or per group (about 45).** Easier for the AI to pick, but many
  clients slow down or cut the list above about 100 tools, and each new command changes the tool
  list.
- **C. OpenLDR ships its own browser tools.** One server for everything, but core would carry
  Playwright and repeat what browser MCPs already do.

## Decided

- Both versions in the first slice (operator, 2026-12-07).
- Approach A (operator, 2026-12-07).
- The demo goal includes driving the browser, through a Playwright MCP (operator, 2026-12-07).

## My calls (the operator can overrule)

- **Which commands each version offers.**
  - Laptop (`openldr mcp`): `app` and `local` commands. `app` ones go through `/api/cli/run` as
    the CLI does today.
  - Server (`/api/mcp`): `app` commands only. A `local` command runs on the caller's own machine,
    so it means nothing on the server.
  - Neither offers `recovery` commands. They skip sign-in and go straight to the database
    (`auth setup-code`, `db reset` and the rest), so an AI should not reach them through MCP. The
    operator runs them by hand.
- **Commands that ask questions at a terminal.** Stdio MCP has no terminal. The laptop version
  hides `login` and `logout` (it uses the sign-in that already exists) and any command that
  prompts, such as `network` (`packages/cli/src/network.ts:28`). `whoami` stays.
- **Files.**
  - The laptop version passes file paths through as the CLI does today, so imports and exports
    work.
  - The server version decides per call, not per command. A call that names a file or folder
    (any argument or option with a path mark in `command-meta.ts`) is refused, with a message
    that says to use the laptop version. The same command without a file runs. 44 commands have
    path marks, and most marks are optional, so refusing whole commands would drop too much.
  - A command with `localWhen` (for example `artifact publish`, `command-meta.ts:191`) runs on
    the server only when its options make it an app command. Otherwise it is refused, as a
    `local` command is.
  - The AI client's files are not on the server. Sending them inside a tool call is a later
    design.
- **Where the server gets command help.** The server may import only `@openldr/cli/meta`, and that
  file must pull in nothing else (`command-meta.ts:4`). So the CLI build writes the full command
  list (`listCommands`, the same data as `openldr commands --json`) to a JSON file, and the server
  ships and reads that file. A new command reaches the server version with the next build and no
  MCP change. The laptop version reads the command tree directly.
- **Output.** Standard output as text, standard error as text, exit code as a number. The CLI's
  default JSON stays as it is. Long output is cut at a limit the builder picks, and the cut is
  said in the result.
- **Library.** The official MCP TypeScript SDK (`@modelcontextprotocol/sdk`): stdio for the
  laptop, Streamable HTTP for the server.
- **Audit.** Same row as `/api/cli/run`, including its `origin.via` value
  (`packages/audit/src/store.ts:20`, today `'access-key' | 'cli'`). No `mcp` value is added in
  this slice: it would widen that type and may need an audit-page label in three languages.
- **Secrets shown to the AI.** `user create` and `user key create` print a password or key once.
  Through MCP that lands in the AI's conversation. The docs say so plainly. Nothing is hidden,
  because the demo needs the password to sign in as the new user. `user reset-password` is a
  `recovery` command (`command-meta.ts:183`), so MCP does not offer it. A demo that resets a
  password does it in Studio.

## Constraints

- AGENTS.md section 6, definition of done:
  - CLI parity: the feature is the CLI, so this is met.
  - Docs in en, fr and pt. A web docs page "AI access (MCP)" covers both versions, client setup
    for Claude Code, Codex and Claude Desktop, pairing with a Playwright MCP, and the secrets
    warning. An in-app how-to covers making an access key for MCP.
  - Mobile: no new Studio screen, so nothing to check.
  - Landing changelog: run `pnpm make:changelog` after the merge.
- `apps/server` lint: the return/await `reply.send` rule applies to the new route.
- Core holds no product-specific code (AGENTS.md section 8). The MCP is generic, so it fits.
- The server version must work behind the existing gateway and TLS setup with no new port.

## Left to the builder

- How the server version calls the CLI runner: in process, sharing what `registerCliRoutes`
  returns, or another way that keeps one permission check. Not an HTTP call back to itself if it
  can be avoided.
- How the laptop version starts commands: in process through the command tree, or as a child
  `openldr` process. Pick the one that keeps `run-through-app.ts` as the only path to the server.
- How `search_commands` matches words.
- The output size limit.
- Test layout. At least: a route test that pins `/api/mcp`'s answers and its refusals (no key,
  missing permission, destructive without confirm, a recovery or file command), and a stdio test
  that lists tools and runs a `local` command.

## How we will know it works

1. In Claude Code with `openldr mcp` and a Playwright MCP, against the dev stack on port 3000:
   "create a role demo-viewer with dashboard view only, create user demo1 with it, then open Studio
   and sign in as demo1". The role and user exist, and the browser shows demo1's Studio.
2. The same role and user steps through `/api/mcp` with an access key.
3. A key whose user lacks `users.manage` is refused on `user create`
   (`command-meta.ts:569`), with the same message the CLI gives.
4. On the server version, `test-catalog export` without `--out` runs, or is refused with the same
   message the CLI gives, and the same command with a file path is refused with the "use the
   laptop version" message.
5. A destructive command without `confirm: true` is refused and changes nothing.
