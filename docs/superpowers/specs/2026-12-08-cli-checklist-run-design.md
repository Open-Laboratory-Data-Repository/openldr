# The checklist run through the CLI: design

Date: 2026-12-08. Status: draft for the operator's approval.

## Why

The operator wants to run webinars without typing and clicking through every step. On 2026-12-07
the `openldr mcp` server was built so an AI can drive the CLI in plain words, and a short demo
proved it on the 3220 test install. The open question is how much of the real work it can carry.

The computer-use checklist (`docs/testing/computer-use-checklist.md`) already answers that
question for computer use. It has 197 rows. Claude and Codex each scored 173 on 2026-12-04. In
the operator's words: "the overall goal is to perform the same checklist as you did via computer
use, since we know what that scores and its capable".

So this run does the same 197 rows, scored by the same rules, but driven through the CLI over
MCP. The score sits beside 173.

## Goals

- Every checklist row scored by the checklist's own rules (PASS +1, FAIL -1, BUG 0, BLOCKED).
- Each row also says how it was done: CLI, browser, shell or virtual screen. This gives a second
  number: how many rows the CLI did on its own.
- The run needs nobody at the keyboard. It is the proof that the work can run before a webinar.
- A comparison with the 2026-12-04 Claude run. It lists every row whose score differs, and why.

## Non-goals

- Fixing CLI gaps before or during the run. `docs/testing/cli-gaps-verdict.md` already lists
  them. The run measures them.
- Improving the MCP search before the run. The 2026-12-08 demo showed it missed `doctor` and
  `health`. The run measures the tool as it is (my call).
- A Codex run. It can follow later and fill a second column in the same results file (my call).
- Any change to the checklist file itself.

## Anti-goals

- A score that does not compare with 173. The run keeps the checklist's rules, rows and order.
- Help from the operator during the run. As in the checklist, a row that needs the operator is
  FAIL.
- Touching the operator's dev stack, the 3220 test install, or anything the checklist says to
  leave alone.
- A tester that reads the operator's own Claude setup (`~/.claude/CLAUDE.md`, memory, hooks).
  The 2026-12-08 demo did read it, and tried to follow the operator's phone instructions.

## Approaches

Three choices, each made by the operator on 2026-12-08.

1. **Rows the CLI cannot do.**
   - Chosen: CLI first, then the browser. Each row records which way it was done. The total
     compares with 173, and the CLI-only count comes out as well.
   - Not chosen: CLI only, with a no-score mark on rows the CLI cannot do. That is a clean
     coverage measure, but its total does not compare with 173.
2. **Which OpenLDR.**
   - Chosen: release 0.1.21 (and 0.1.22, below) and install it fresh. The CLI and the server
     match, as a lab would get them.
   - Not chosen: 0.1.19 with main's CLI. It is the same server as the 173 runs, but the CLI is
     150 commits newer, so rows could fail on that gap alone.
   - Cost of the choice: the baseline moves. Fixes made after 0.1.19 can raise a row's score.
     The comparison names those rows.
3. **Who runs it.**
   - Chosen: unattended. A script runs `claude -p` once per checklist section.
   - Not chosen: one watched interactive session. It is easier to steer, but it does not prove
     the work runs on its own.

## What is decided

### Releases

- Release **0.1.21** from main as the base, and **0.1.22** as the update target. The update rows
  (V6, X2) update a running install to a newer signed release, as 0.1.19 did to 0.1.20.
- Same steps as 0.1.19 and 0.1.20 (see the release memory note): the release key on this box,
  `DOCKER_CONTEXT=default`, a dry run first, then check every asset and signature.
- The checklist says 0.1.19 and 0.1.20 throughout. For this run, read 0.1.21 for 0.1.19 and 0.1.22
  for 0.1.20. The tester prompt says so. The results file records it.

### How the tester acts

The checklist's "How a run works" holds, with these changes for this run:

- **CLI first.** For each row, the tester first looks for an `openldr` command that does the step,
  through `search_commands` and `describe_command`. If one does, it must use it. It uses Studio
  through the Playwright browser only when it found no command, or when the step is about Studio
  itself (sign-in screens, the language of a page, the phone view).
- **"Pass when" through the CLI.** Most "Pass when" lines name a fact ("the user is listed with
  that role"). CLI output showing that fact meets it. Where the line names something only a
  screen shows ("the whole UI switches", "the logo shows"), the tester checks it in the browser.
  The row is then "CLI+browser".
- **Shell steps stay shell steps.** The installer, the webhook call, the backup commands, the
  examples scripts and the virtual screen (`docs/testing/vscreen/vscreen`) run in the tester's
  shell, exactly as the checklist allows. Writing its own scripts or reading OpenLDR's source is
  still not allowed.
- **The CLI the tester uses** is the one the installed 0.1.21 release gives, signed in as the
  guide "CLI access" says (row A9). The MCP server is that CLI's `openldr mcp`. Until A9, the
  tester has no MCP for OpenLDR, which matches the checklist: A1 to A8 come before the CLI sign-in.

- **`openldr` in the shell counts as CLI** (my call). The MCP leaves some commands out on purpose
  (`auth setup-code`, `user reset-password`, `login`, `logout`), and an AI running a webinar has a
  shell too. The Via column tells the two apart: `MCP` for a command run through the MCP tools,
  `CLI` for `openldr` typed in the shell. A row the tester could only do in the shell because the
  MCP search missed the command notes that, so the search misses still show.
- **A row that names a page or a method is done that way** (my call). R2 names "Settings >
  Network", R9 says to approve in Studio and decline with the CLI, S2 and S3 compare with Studio.
  Those rows test what they were written to test. CLI first applies only to rows that say what to
  do, not how. This keeps the comparison with Dec 4 fair.
- **Each install gets its own MCP server** (my call): the site from A9 on, central for section R
  and X, the standalone launcher for W. The Docker install's `openldr` runs the CLI inside the api
  container with `docker compose exec -T`, which passes standard input, so `openldr mcp` should
  work through it. The probe run checks that for each install before the real run. Where it does
  not work, those rows use the shell `openldr`, and the results file says so.
- **The browser is `cu-browser` and `cu-browser-2`** (my call), the pinned Playwright browsers the
  Dec 4 run used. They reach only the test ports and pass the certificate warning on their own.
  Another browser would change browser rows for reasons that have nothing to do with the CLI.

The "Via" value for each row is one of: `MCP`, `CLI`, `browser`, `shell`, `vscreen`, or a mix
joined by `+`.

### The runner

- A script runs one section at a time, in the checklist's order (A, B, C, ... X, Y, U).
- Each section is one `claude -p` run on `claude-sonnet-5-5`, the model the 2026-12-04 Claude run
  used.
- Its prompt holds: the tester brief, the run rules above, that section's rows, and the results
  file so far (so it knows which rows passed, and which are BLOCKED).
- It writes its scores into the results file and its evidence (screenshots, command output) into
  `~/cli-run/evidence/`.
- It runs from a folder outside the repo (`~/cli-run/`) with settings sources limited so the
  operator's `CLAUDE.md`, memory and hooks are not loaded. `--bare` cannot be used: it refuses
  the subscription sign-in. A probe run checks the isolation before the real run.
- Its tools: the openldr MCP for each install that has one, `cu-browser` and `cu-browser-2`, and
  a shell.
- Stop rule: if a root row scores FAIL or BUG, the script stops, as the checklist says.
- A section that crashes or stops is run again from its first unscored row. Rows already scored
  stay as they are.
- Time: each row keeps its 15-minute limit (90 for E9 and E10). The tester notes each row's start
  and end time. The script also gives each section a wall-clock limit of its rows times 15 minutes.

- Both are public releases on GitHub and GHCR, as 0.1.19 and 0.1.20 were (operator, 2026-12-08:
  "Publish both").

### The environment

The Dec 4 site install still runs on 8081 and 8444, and `~/cu-test/` holds its folder and a
restore folder. Before the run, `~/cu-test/` is packed into one archive, then the site's
containers and `~/cu-test/` are removed (operator, 2026-12-08: "Archive, then remove"). The
evidence and logs in `~/cu-runs/` stay as they are.

After that, exactly the checklist's: the scratch environment on this computer, the same ports (8081/8444 site,
8082/8445 central, 8083/8446 evaluation, 3100 standalone), a fresh `~/cu-test/`, and the
preflight in "Before each run". The 3220 test install keeps running on its own port and is not
touched.

### The results file

`docs/testing/cli-run-2026-12.md`, committed. It holds:

- A "Where a run is" block like the checklist's: model, start time, releases, install flags,
  preflight result, last row done, totals.
- One table row per checklist ID: `ID | Dec 4 Claude | CLI run | Via | Note`. "Dec 4 Claude" is
  the Claude column as it stands now, with the 2026-12-07 reruns (my call).
- Totals: the score, the PASS / FAIL / BUG / BLOCKED counts, the number of rows done by the CLI
  alone, and the number that needed the browser.
- The comparison: each row whose score differs from Dec 4, with the reason. A row that improved
  because of a fix made after 0.1.19 names that fix's commit.

## Left to the builder

- The exact prompt wording and the tester brief for this run.
- How the shell is limited to the commands the checklist allows, if `claude -p` gives a way.
- Which Playwright MCP version to pin, and its output folder.
- How the script finds the first unscored row when it restarts a section.

## Risks

- The MCP search can miss commands (as with `doctor` and `health`). Rows then score FAIL. That is
  a real finding, but it means the score measures the search as well as the CLI.
- `claude -p` has no human to unblock it. A page that needs one click it cannot find ends the
  row as FAIL.
- Section V needs the virtual screen and section R needs a second install with Keycloak. Both
  ran on 2026-12-04 with the same kit.
