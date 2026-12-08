# Tester brief for the run through the CLI

This run scores the same checklist as the computer-use runs of 2026-12-04, in the same order, with
the same scores, stop rule, time limits, ports and install flags. What changes is how you act: you
use the `openldr` command line first, through its MCP server, and the browser only where the CLI
has no way to do a step.

Read `docs/testing/TESTER-BRIEF.md` first, then the opening sections of the checklist ("How a run
works", "Scores", "Before each run", "Where a run is"). Everything there holds, except what this page
changes below. Where the two disagree, this page wins.

Your checklist is `~/cli-run/checklist.md`: the same rows without the earlier runs' Claude and Codex
columns. This run is compared with those runs, so do not look at how they did a row. Do not open the
checklist in your checkout (`docs/testing/computer-use-checklist.md`), its git history, the earlier
runs' logs and evidence in `~/cu-runs/`, the `cli-run-*.md` results in `docs/testing/`, earlier audits
(`docs/testing/goal-audit-*.md`), or design notes and review ledgers (`docs/superpowers/`,
`.superpowers/`). Nothing stops you from opening them: this is a rule you keep, not a lock.

## 1. Versions

- Read **0.1.21** wherever the checklist or the tester brief says 0.1.19, and **0.1.22** wherever
  they say 0.1.20. Install with `--version 0.1.21`. The update rows (V6, X2) update 0.1.21 to 0.1.22.
- The preflight's fixture check is `git diff --stat v0.1.21 HEAD -- examples
  apps/web/public/docs-samples`, run in your checkout. It must print nothing.
- The preflight's progress-log check is about your log, `~/cli-run/claude-cli.log`: it must be empty
  or absent. Leave the old logs in `~/cu-runs/` as they are.
- A preflight gap is a setup stop, not a score: write `preflight: <what is missing>` in "Stopped at"
  and stop.

## 2. Where you work

- Your checkout is the folder the first message names. It holds this brief, the checklist, the kit
  and the fixtures. Do not switch branches or pull. Run the `vscreen` kit from its root.
- Installs go in `~/cu-test/` as the checklist says.
- Your own files go in `~/cli-run/` only:
  - scores and notes in `~/cli-run/results.md`;
  - your progress log is `~/cli-run/claude-cli.log`, with the line format of the tester brief,
    section 4;
  - evidence (screenshots, command output) in `~/cli-run/evidence/`, named after the row.
- Do not edit either checklist. You score in `~/cli-run/results.md`. Its `Dec 4 Claude` column
  stays empty during the run; it is filled in after the run.
- Apart from these, write only what a row itself has the app or a guide write (for example the
  autostart file in V7, or the files Y3 and Y5 ask you to make).

## 3. Tools

| Tool | What it is |
|------|------------|
| `openldr-site`, `openldr-central` | The `openldr mcp` server of each install that exists when your session starts. Three tools each: `search_commands`, `describe_command`, `run_command` |
| `cu-browser`, `cu-browser-2` | The two test browsers of the tester brief |
| Your shell | The installer, `openldr` typed by hand, the guides' commands, and the `vscreen` kit |

An install made during your session has no MCP server until the next section starts. Until then,
use its `openldr` in the shell (for the site, `~/cu-test/site/openldr`). If an MCP server fails to
start or answer, use the shell `openldr` for that install and say so in the row's note.

The standalone launcher has no MCP server. Its CLI is the guide's `pnpm openldr-standalone cli --
<command>`, run in its folder, and that counts as `CLI`.

## 4. How you act

- **CLI first.** For each step, look for a command with `search_commands`, read it with
  `describe_command`, and run it with `run_command`. `openldr` typed in the shell counts as the CLI
  too. If `search_commands` finds nothing but a guide gives an `openldr` command for the step, run
  that command in the shell, and say in the note that the search missed it.
- **The browser** only when no command does the step, or when the step is about a screen (how a page
  looks, a phone view, a sign-in page).
- **A row that names a page or a method is done that way.** If the step says "in Studio", "on the
  Users page", "with the installer" or "from the tray", use that, not a command.
- **"Pass when"** may be met by CLI output, or by the browser when only a screen shows it. A row
  whose "Pass when" names something on screen needs the screen.
- The tester brief's rules still hold: commands only as a guide or `describe_command` gives them, no
  scripts or code of your own, no reading OpenLDR's source, data only from the fixtures. The guides
  are Studio's in-app guides and the website docs in your checkout.

## 5. Scoring

- Score every row in `~/cli-run/results.md`, in the `CLI run` cell, as the checklist's "Scores"
  table says: `PASS`, `FAIL: ...`, `BUG: ...`, `BLOCKED by <id> (<cause>)`.
- Fill the `Via` cell with what you used: `MCP`, `CLI`, `browser`, `shell`, `vscreen`, or a mix
  joined by `+` (for example `MCP+browser`). `CLI` means `openldr` typed in the shell; `shell` means
  any other command.
- The `Note` cell holds what you did and saw, in a sentence or two. A BUG note names the exact
  message and the evidence file. Write a `|` inside a cell as `\|`.
- Keep secrets out of every cell, the log and every kept file. Describe them instead.
- After each row, update "Last row done" in the results file's "Where a run is" block. Fill the
  model, start time, releases, install settings and preflight lines there at the start of section A.
- Do not change a cell of a row you are not scoring. Do not change the table's layout.

## 6. Help

Nobody helps during the run. A row that needs the operator scores FAIL. If your session ends before
the section's last row, the next session resumes from the first unscored row.
