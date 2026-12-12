# OpenLDR usable by a small model

Date: 2026-12-12. Status: draft for the operator's approval. Agreed between Claude and Codex over
the relay (messages #1663 to #1670). Nothing in CE changes before approval.

## Aim

A small offline model can find its way in OpenLDR. The bar is Gemma 4 E4B on the operator's own
engine. The operator's words: "if a small model like gemma understands how to navigate openldr, then
any frontier model should be able to."

Gemma has two jobs:

- test each release against the checklist;
- help a lab technician who works offline.

## Goals

- One product. The same Studio, CLI and MCP server that a lab uses.
- Every change is proved by a gap with a file and a line, or by a step file from a run.
- Each rule has an automatic check, so new code cannot bring the gap back.
- A score per release that shows whether Gemma got further.

## Not goals

- No separate view, mode or tool set made for small models.
- No change that only helps a model. Each change must also help a person, for example someone on a
  screen reader or someone typing a search.
- No wider access to credentials for the MCP server.

## What would make this a failure

- Gemma scores higher because the test got easier, not because the product got clearer.
- A PASS that no independent readback supports is counted as progress.

## Approaches considered

1. Fix each gap as a run shows it. Cheap, but nothing stops the gap returning.
2. A separate simple surface for small models. Gemma would score well on it, but it is a second
   product to keep in step and it is not what a lab uses.
3. A short standard with automatic checks, started with the gaps already proved. **Chosen.**

The operator left the choice to Claude and Codex. Both chose 3.

## The rules to build now

### R1. A control with two states says which state it is in

Owner of the design: Codex.

Proof of the gap:

- `apps/studio/src/shell/AppShell.tsx:179`. The sidebar button's label names the next action
  ("Collapse sidebar"). Nothing on the button says whether the sidebar is open.
- `apps/studio/src/shell/AppShell.tsx:381`. The theme button's label names the next theme. Nothing
  says which theme is on.
- Run evidence: Gemma judged the theme from the button's label (row B4, both runs). Codex's readbacks
  for B4 and B6 are in `codex-gemma-checklist-1212/directed.out`, lines 6 and 8.

What to build: the state on the rendered control, with the attribute that fits its role. Native and
Radix controls already do this, so the work is on hand-made toggles. Test the state attribute and the
visible result after a reload.

Not a gap: `components/ui/combobox.tsx:46` already has the combobox, listbox and option roles.

### R2. A command can be found with ordinary words

Owner: Claude.

Proof of the gap:

- `packages/cli/src/program.ts:2145`, `:2157`, `:2161`. `user list`, `user show` and `user create`
  have no description. About 19 of 380 commands have none.
- `packages/cli/src/mcp/tools.ts:37-44`. Search keeps a command only when every word of the query is
  found in its path or description.
- Run evidence, row C1 of run `2026-12-12-1437`: Gemma searched "create user role" and got nothing.
  It searched "user role" and got four commands, none of them `user create`. It then tried
  `sync job add-user`, failed, and 15 rows after C1 were blocked.

What to build:

- a description for every command that lacks one;
- a fixed list of ordinary queries, each with the command it must find, kept as a test;
- if those queries still fail, search ranks by the words it finds and no longer needs every word.
  An exact command name must still come first.

Examples in help text are added only where a run shows a wrong call.

### R6. A stale sign-in in the MCP server leads to one clear step

Owner: Claude.

Proof: in the first run a CLI sign-in made after the MCP server started was not picked up. Every
command then failed. `packages/cli/src/client/request.ts:13-16` explains why: the server cannot read
the host's session file, by design.

What to build: prove the supported reconnect steps end to end, with today's restart message as the
baseline, and make the message name the one step for the app in use. After the reconnect, check that
the same user and the same site are in use. No wider access to the session. The tester's own fix (restart the MCP server
after a sign-in) stays in the test tool.

## Rules deferred, with the evidence that would bring them back

- **R3, a confirmed result after every action.** Studio already shows a toast after the server
  answers. The run that seemed to show a gap had a fault in Claude's tester, which hid the toast.
  Bring back if a run shows a double submit or a lost answer.
- **R4, a destructive action names its exact target.** Asked to remove the standalone launcher (row U6),
  Gemma chose Central twice. That was in Codex's private test machine, its driver stopped both tries,
  and it was a clean-up step on the host, not a Studio dialog. Codex reviews one named destructive
  flow before anything is proposed.
- **R5, a long job can be reopened.** No run has lost a job yet. Bring back when a named job cannot
  be found again after leaving its page.

## How progress is measured

- The `local` tester in `ti` (repo `openldr-ce-tests-interactive`) runs the release checklist with
  Gemma. It gets the row, the guides and general tools. No steps written for a row.
- At least one offline technician task with a known answer is added beside the checklist.
- Every finish is checked against an independent readback. A PASS with no support is counted apart.
- Before and after each rule, the same rows are run several times, with an unchanged baseline, so a
  gain can be tied to one change.

## Definition of done for each rule

The usual five places apply where they fit: Studio, CLI, docs in en, fr and pt, mobile view, and the
landing changelog. R1 touches Studio and its mobile view. R2 and R6 touch the CLI and the MCP guide.

## Left to the builder

- Which hand-made toggles besides the two named ones lack state. The R1 check finds them.
- The wording of each missing description.
- The list of ordinary queries for the R2 test, started from the queries Gemma typed in the runs.
