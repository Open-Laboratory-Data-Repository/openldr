# Usable by a small model, rules R2 and R6: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan
> task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A command can be found with ordinary words, and a stale MCP sign-in tells a model there is
nothing it can run to fix it.

**Architecture:** All work is in `packages/cli`. Descriptions go on the commander definitions in
`program.ts`. Search stays one pure function in `mcp/tools.ts`; it changes from "every word must be a
substring" to "rank by words found". The stale sign-in text is one constant in `client/request.ts`.

**Tech stack:** TypeScript, commander, vitest. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-12-usable-by-a-small-model-design.md`

## Global constraints

- Stay out of `apps/studio`. Rule R1 is Codex's and lives there.
- No wider access to credentials for the MCP server.
- An exact command name must still come first in search.
- Examples in help text are not added in this plan.
- Docs change in en, fr and pt together, or not at all.
- No `Co-Authored-By` trailer. No em dashes in new text.
- Package tests: `pnpm --filter @openldr/cli test`. Typecheck: `pnpm --filter @openldr/cli typecheck`.
  Read the exit code after a redirect, never through a pipe.

## Review focus

1. A query of only stop words ("the", "a") returns nothing and does not throw.
2. A one-letter word ("i") does not match inside a longer word ("import").
3. A plural ("users") finds the singular command group ("user") and the other way round.
4. Search never returns a command that `offered()` hides (login, logout, mcp, recovery).
5. A long result list is cut, so a small model's context is not filled by one search.

Each line has its test in Task 2.

---

### Task 1: Every command has a description

**Files:**
- Modify: `packages/cli/src/program.ts` (28 commands, listed below)
- Test: `packages/cli/src/command-list.test.ts`

**Interfaces:**
- Consumes: `listCommands(buildProgram()): CommandEntry[]`.
- Produces: every `CommandEntry.description` is non-empty. Task 2's query test relies on it.

The 28 commands with no description today: `artifact build`, `artifact keygen`, `artifact pack`,
`artifact publish`, `artifact sign`, `artifact test`, `audit list`, `connectors update`,
`pipeline logs`, `pipeline retry`, `pipeline status`, `plugin list`, `plugin test`,
`provenance audit`, `queue status`, `report list`, `report run`, `terminology expand`,
`terminology lookup`, `terminology translate`, `terminology validate-code`, `user activate`,
`user create`, `user deactivate`, `user list`, `user preferences show`, `user show`, `users list`.

- [ ] **Step 1: Write the failing test** in `command-list.test.ts`:

```ts
it('gives every command a description of at least three words', () => {
  const bare = listCommands(buildProgram()).filter((r) => r.description.trim().split(/\s+/).length < 3).map((r) => r.path);
  expect(bare).toEqual([]);
});
```

- [ ] **Step 2: Run it.** `pnpm --filter @openldr/cli exec vitest run src/command-list.test.ts`.
  Expected: FAIL, listing the 28 paths.
- [ ] **Step 3: Add `.description(...)` to each of the 28.** One plain sentence each, saying what the
  command does in the words a person would search for. Read each command's action and options first.
  `user create` must name the role and the temporary password, since row C1 searched for "role".
- [ ] **Step 4: Run the test again.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(cli): a description for every command`.

### Task 2: Search finds a command from ordinary words

**Files:**
- Modify: `packages/cli/src/mcp/tools.ts` (`searchCommands`)
- Test: `packages/cli/src/mcp/tools.test.ts`, and a new `packages/cli/src/mcp/search-queries.test.ts`
  that runs on the real command list.

**Interfaces:**
- Consumes: Task 1's descriptions.
- Produces: `searchCommands(list, query, mode)` keeps its signature and its return shape. New
  behaviour: results are ordered best first and cut at `SEARCH_LIMIT = 12` (exported).

Matching, in order:

1. Split the query into lower-case words. Drop the stop words
   `a an the all my me i to of for in on and or is do how`.
2. A word matches a command when it equals a word of the path or description, or one is the other
   plus a trailing `s`, or the path word starts with it and the query word has 4 letters or more.
   Words of the path and description are split on anything that is not a letter or a digit.
3. Also match when the whole query with its spaces removed equals a path word (`who am i` finds
   `whoami`). This check runs before stop words are dropped.
4. Score: 3 for each query word found in the path, 1 for each found only in the description. A
   command with score 0 is left out. A query whose kept words all sit in the path, in any order, and
   cover the whole path, ranks first of all.
5. Ties keep path order. Cut at `SEARCH_LIMIT`.

- [ ] **Step 1: Write the failing tests.**

In `tools.test.ts`, on the file's small hand-made list, replace the "matches every query word" test
with tests named for the review focus:

```ts
it('ranks a command with more query words above one with fewer');
it('puts the exact command name first');
it('returns nothing for a query of only stop words');
it('does not match a one-letter word inside a longer word');
it('matches a plural to its singular and back');
it('never returns a command that is not offered');
it('cuts a long result at SEARCH_LIMIT');
```

In `search-queries.test.ts`, on `listCommands(buildProgram())` in mode `'server'`: each query must
have its command among the first three results.

| Query | Command |
|-------|---------|
| create user role | user create |
| create a user | user create |
| show all users | user list |
| list users | user list |
| who am i | whoami |
| health check | health |
| list roles | roles list |
| reset password | user reset-password |
| backup now | backup now |
| user create | user create (first) |

If `user reset-password` is not offered in server mode, use the command that is, and say so in the
ledger.

- [ ] **Step 2: Run both files.** Expected: FAIL on the new tests.
- [ ] **Step 3: Rewrite `searchCommands`** to the matching above.
- [ ] **Step 4: Run both files, then the whole package.** Expected: PASS.
- [ ] **Step 5: Update the tool's own description** of `search_commands` where the MCP server
  declares it, if it says every word must match. Find it with `grep -rn "search_commands" src`.
- [ ] **Step 6: Commit.** `feat(cli): command search ranks by the words it finds`.

### Task 3: A stale MCP sign-in says no command can fix it

**Files:**
- Modify: `packages/cli/src/client/request.ts:16` (`MCP_SESSION_STALE`)
- Test: `packages/cli/src/client/session.test.ts` (it already asserts on the constant)
- Docs: `apps/web/src/docs/*/{en,fr,pt}/ai-access.md` where the restart is described.

**Interfaces:** none new.

New text, exact:

`This AI connection still holds the sign-in from when it started, and OpenLDR no longer takes it. No command can fix this from inside the connection. Ask the person to restart the AI app; it then uses the new sign-in.`

- [ ] **Step 1: Write the failing test** in `session.test.ts`:
  `expect(MCP_SESSION_STALE).toMatch(/No command can fix this from inside the connection/)`.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Change the constant.**
- [ ] **Step 4: Run the file.** Expected: PASS.
- [ ] **Step 5: Docs.** Where `ai-access.md` quotes or describes the message, bring en, fr and pt in
  step. If only en has the page, say so in the ledger and change nothing in fr and pt.
- [ ] **Step 6: Commit.** `fix(cli): the stale sign-in message tells a model to ask the person`.

### After the tasks

- Whole package: `pnpm --filter @openldr/cli test` and `pnpm --filter @openldr/cli typecheck`.
- HONEST NON-PROOF to carry into the report: the reconnect steps are not proved end to end here.
  That needs an install with the Docker wrapper and a real AI app restart.
- The gain for Gemma is measured by a `ti` run after a merge and a release, not by these tests.
