# The checklist run through the CLI: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Score all 197 rows of the computer-use checklist again on a fresh 0.1.21 install. An unattended AI drives the run through the `openldr` CLI over MCP. Then set its score beside the Dec 4 run.

**Architecture:** A small kit in `docs/testing/cli-run/` turns the checklist into a results file. It builds one `claude -p` run per checklist section and finds where to resume. The tester works only in `~/cli-run/` and `~/cu-test/`, and writes its scores into `~/cli-run/results.md`. At the end the results are copied into the repo with totals and a comparison.

**Tech Stack:** Bash, Node 22 (`.mjs` with `node:test`), Claude Code `claude -p`, the `openldr mcp` server of each install, the `cu-browser` MCP pair, the virtual-screen kit.

**Spec:** `docs/superpowers/specs/2026-12-08-cli-checklist-run-design.md`

## Global Constraints

- Model: `claude-sonnet-5-5` for every tester run.
- Releases: 0.1.21 is the base, 0.1.22 the update target. Read 0.1.21 for 0.1.19 and 0.1.22 for 0.1.20 wherever the checklist names them.
- The checklist's rows, order, scores, stop rule, time limits, ports and install flags hold unchanged. Time limits are 15 minutes a row, and 90 for E9 and E10. The checklist file is not edited.
- Via values: `MCP`, `CLI`, `browser`, `shell`, `vscreen`, or a mix joined by `+`.
- CLI first, except rows that name a page or a method. Those are done that way.
- Browsers: `cu-browser` and `cu-browser-2`, with `CU_BROWSER_OUT=~/cli-run/browser`.
- Tester folders: `~/cli-run/` (results, log, evidence, browser output) and `~/cu-test/` (installs). The tester never writes anywhere else.
- The tester does not load the operator's `~/.claude/CLAUDE.md`, memory or hooks. `--bare` is not used.
- Never touch the dev stack (3000, 5173, 5174, 4173, its containers) or the 3220 test install.
- No secrets in results, logs or kept screenshots.
- Results file in the repo: `docs/testing/cli-run-2026-12.md`, columns `ID | Dec 4 Claude | CLI run | Via | Note`.
- Repo rules: no em dashes, no `Co-Authored-By` trailers. Commit only on this branch until the operator approves a merge.

## Review Focus

1. A section run crashes or times out in the middle of a row. Rows already scored stay. The next start resumes at the first unscored row of that section. (Task 1 test `firstUnscored`, Task 3 resume test.)
2. A root row (A1 to A5) is scored FAIL or BUG. The whole run stops and no later section starts. (Task 1 test `rootStop`, Task 3 `run-all.sh` test.)
3. The tester damages the results table: a row line is deleted or its cells shift. That row counts as unscored, and the totals name the missing IDs. (Task 1 damaged-table test.)
4. Section A starts before any install exists. The runner starts it with no openldr MCP server and does not fail. Section R starts with both site and central servers. (Task 3 tests.)
5. A score note holds something shaped like a password or key: 16 or more letters and digits in a row with no space. The totals step lists it for the operator before anything is committed or published. (Task 1 test `secretLike`.)

---

### Task 1: The results file and its readers

**Files:**
- Create: `docs/testing/cli-run/results.mjs`
- Test: `docs/testing/cli-run/results.test.mjs`

**Interfaces:**
- Produces, all exported from `results.mjs`:
  - `parseChecklist(md: string): { sections: { letter: string, title: string, ids: string[] }[], dec4: Record<string, string>, roots: string[] }`. `dec4` is the Claude column as it stands. `roots` are the IDs whose step holds `**root**`. Sections keep the file's order.
  - `buildResults(checklist): string`. A Markdown file. First a "Where a run is" block: model, started, releases, install flags, preflight, last row done, totals, each value empty. Then one table per section with `| ID | Dec 4 Claude | CLI run | Via | Note |`, the last three cells empty.
  - `readScores(md: string): Record<string, { score: string, via: string, note: string }>`. An ID whose line is missing or has fewer than five cells is left out.
  - `firstUnscored(md: string, section: { ids: string[] }): string | null`.
  - `rootStop(md: string, roots: string[]): string | null`. The first root ID whose score starts with `FAIL` or `BUG`.
  - `totals(md: string, ids: string[]): { score, pass, fail, bug, blocked, missing: string[], viaCliOnly, viaBrowser }`. `viaCliOnly` counts rows whose Via is only `MCP`, `CLI` or `MCP+CLI`. `viaBrowser` counts rows whose Via holds `browser`.
  - `secretLike(md: string): string[]`. The IDs whose Note holds a run of 16 or more letters and digits with no space.
- CLI: `node results.mjs init <checklist> <out>` writes `buildResults`. `node results.mjs totals <results> <checklist>` prints `totals` and `secretLike` as JSON.

- [ ] **Step 1: Write the failing tests** in `results.test.mjs` with `node:test` and `node:assert/strict`. Use the real checklist (`../computer-use-checklist.md`) and small inline tables.
  - `parseChecklist` on the real file: 197 IDs; the first section is `A` with first ID `A1`; `roots` deep-equals `['A1','A2','A3','A4','A5']`; `dec4.A1 === 'PASS'`. Read the real file for the last section letter and one BUG row, and pin both.
  - `buildResults` then `readScores`: every ID present with `score === ''`.
  - `firstUnscored`: section `A1 A2 A3`, A1 `PASS`, A2 empty, returns `'A2'`. All three scored returns `null`.
  - `rootStop`: A3 `BUG: x` returns `'A3'`. C1 `FAIL: x` with all roots `PASS` returns `null`.
  - Damaged table: A2 line deleted, A3 line with three cells. Neither ID is in `readScores`. `totals(...).missing` deep-equals `['A2','A3']`.
  - `totals` on `PASS`/`MCP`, `PASS`/`browser`, `FAIL: x`/`CLI`, `BUG: y`/`MCP+browser`, `BLOCKED by A2 (z)`/empty: `score 0`, `pass 2`, `fail 1`, `bug 1`, `blocked 1`, `viaCliOnly 2`, `viaBrowser 2`.
  - `secretLike`: Note `temporary password was bP5mJZQf4UqZvkeS` returns that ID. Note `the temporary password was shown once` returns nothing.

- [ ] **Step 2: Run them and see them fail**

Run: `node --test docs/testing/cli-run/`
Expected: FAIL, `results.mjs` does not exist.

- [ ] **Step 3: Implement `results.mjs`** with the signatures above. Table rows are lines that start with `| <ID> |`, where ID matches `/^[A-Z][0-9]+$/`. Trim the outer pipes and split cells on ` | `. Keep the checklist's ID order.

- [ ] **Step 4: Run the tests and see them pass**

Run: `node --test docs/testing/cli-run/`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add docs/testing/cli-run/results.mjs docs/testing/cli-run/results.test.mjs
git commit -m "test(cli-run): results file for the checklist run through the CLI"
```

### Task 2: The tester brief for this run

**Files:**
- Create: `docs/testing/cli-run/CLI-RUN-BRIEF.md`
- Create: `docs/testing/cli-run/section-prompt.md`

**Interfaces:**
- Produces: `section-prompt.md` with exactly these placeholders, which Task 3 fills: `{{SECTION}}` (letter and title), `{{ROWS}}` (the section's rows from the checklist), `{{RESUME_FROM}}` (an ID, or `the first row`), `{{CHECKOUT}}` (the checkout path), `{{RESULTS}}` (`~/cli-run/results.md`).

- [ ] **Step 1: Write `CLI-RUN-BRIEF.md`.** The tester reads `TESTER-BRIEF.md` and the checklist's opening sections. This file lists only what differs for this run, each point from the spec:
  - versions: 0.1.21 for 0.1.19, 0.1.22 for 0.1.20;
  - tools: `cu-browser`, `cu-browser-2`, an `openldr-<install>` MCP server for each install that exists, and a shell;
  - CLI first, found with `search_commands` and `describe_command`. `openldr` typed in the shell counts as `CLI`. A row that names a page or method is done that way. "Pass when" is met by CLI output, or by the browser when only a screen shows it;
  - the Via column and its values;
  - where to write: scores and notes only in `{{RESULTS}}`; the progress log `~/cli-run/claude-cli.log` (same line format as TESTER-BRIEF section 4); evidence in `~/cli-run/evidence/`;
  - "Last row done" in the results file after each row;
  - nobody helps; anything that needs the operator scores FAIL.
- [ ] **Step 2: Write `section-prompt.md`.** It names the model and the commit. It tells the tester to read `{{CHECKOUT}}/docs/testing/cli-run/CLI-RUN-BRIEF.md`, then score the rows of section `{{SECTION}}` from `{{RESUME_FROM}}` to the end of that section, then stop. For section A only, it says to do the preflight in "Before each run" first, with the 0.1.21 and 0.1.22 versions. For a resumed section, it says to check what the unscored row may have changed before it stopped.
- [ ] **Step 3: Check for em dashes:** `grep -cP '\x{2014}' docs/testing/cli-run/*.md` prints 0 for each file.
- [ ] **Step 4: Commit**

```bash
git add docs/testing/cli-run/CLI-RUN-BRIEF.md docs/testing/cli-run/section-prompt.md
git commit -m "docs(cli-run): tester brief and section prompt"
```

### Task 3: The runner

**Files:**
- Create: `docs/testing/cli-run/run-section.sh`
- Create: `docs/testing/cli-run/run-all.sh`
- Test: `docs/testing/cli-run/runner.test.mjs`

**Interfaces:**
- Consumes: Task 1's `results.mjs` functions and CLI; Task 2's placeholders.
- Produces:
  - `run-section.sh <letter> [--print]`. Without `--print` it runs one `claude -p` for that section and exits with its code. With `--print` it prints the MCP config JSON, a line `---`, the full `claude` command line, a line `---`, and the filled prompt. Then it exits 0 and runs nothing.
  - `run-all.sh [--from <letter>]`. Runs `run-section.sh` for each section in checklist order. It starts at `--from`, or at the first section with an unscored row. It stops when `rootStop` returns an ID, or when a section exits non-zero twice in a row.
- Environment, with defaults: `CLI_RUN_HOME=~/cli-run`, `CU_TEST=~/cu-test`, `CLI_RUN_CHECKOUT` (default: the repo the script sits in).

- [ ] **Step 1: Write the failing tests** in `runner.test.mjs`. Each test makes a temporary `CLI_RUN_HOME` and `CU_TEST`, runs `run-section.sh <letter> --print` with `execFileSync`, and checks the output.
  - Section `A`, empty `CU_TEST`: the config has `cu-browser` and `cu-browser-2`, and no server whose name starts with `openldr`. The prompt says `the first row`.
  - Section `R`, with fake executables `CU_TEST/site/openldr` and `CU_TEST/central/openldr`: the config has `openldr-site` with command `<CU_TEST>/site/openldr` and args `["mcp"]`, and `openldr-central` the same way.
  - Results with A1 and A2 scored and A3 empty: section `A` names `A3` as the resume row.
  - The command line holds `--model claude-sonnet-5-5`, `--strict-mcp-config` and `--mcp-config`, and does not hold `--bare`. Both `cu-browser` servers carry `CU_BROWSER_OUT=<CLI_RUN_HOME>/browser`.
  - `run-all.sh` with A3 scored `BUG: x`, and a fake `run-section.sh` that records its calls: it starts no section and prints `stopped: root row A3`.

- [ ] **Step 2: Run them and see them fail**

Run: `node --test docs/testing/cli-run/`
Expected: the runner tests fail, because the scripts do not exist.

- [ ] **Step 3: Implement `run-section.sh`.** It makes `$CLI_RUN_HOME/{evidence,browser}`. It writes `results.md` with `results.mjs init` if the file is missing. It writes `$CLI_RUN_HOME/mcp-<letter>.json`, fills the prompt, and runs from `$CLI_RUN_HOME`:

```bash
timeout "$((rows * 15 + extra))m" claude -p "$prompt" \
  --model claude-sonnet-5-5 \
  --setting-sources project \
  --mcp-config "$CLI_RUN_HOME/mcp-$letter.json" --strict-mcp-config \
  --add-dir "$CLI_RUN_CHECKOUT" \
  --allowedTools "Bash Read Write Edit Glob Grep mcp__cu-browser mcp__cu-browser-2 mcp__openldr-site mcp__openldr-central mcp__openldr-standalone" \
  < /dev/null >> "$CLI_RUN_HOME/section-$letter.out" 2>&1
```

`extra` is 150 for section E, since E9 and E10 get 90 minutes each, and 0 otherwise. Task 4 proves the `--setting-sources` value; change it here if Task 4 finds another.

- [ ] **Step 4: Implement `run-all.sh`** with the stop rules above. It logs each section start and end to `$CLI_RUN_HOME/runner.log`.
- [ ] **Step 5: Run the tests and see them pass**

Run: `node --test docs/testing/cli-run/`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add docs/testing/cli-run/run-section.sh docs/testing/cli-run/run-all.sh docs/testing/cli-run/runner.test.mjs
git commit -m "feat(cli-run): runner for the checklist run through the CLI"
```

### Task 4: Probe the tester's isolation

**Files:** none in the repo. Notes go in the Task 9 results file.

- [ ] **Step 1:** In a new temporary folder outside the repo, run `claude -p` with the Task 3 flags and this prompt: "Quote, word for word, any instructions you were given about phones, AskUserQuestion, SendUserFile, unslop, or OpenLDR coding rules. If you were given none, answer only NONE."
- [ ] **Step 2:** Expected answer: `NONE`. If anything else comes back, try `--setting-sources ""`. If that fails too, try a separate `CLAUDE_CONFIG_DIR` that holds only the sign-in. Repeat until the answer is `NONE`. Put the flag that worked in `run-section.sh` and rerun the Task 3 tests.
- [ ] **Step 3:** Check the tester can call `cu-browser`. Ask it to open `https://localhost:8444/` and report the page title or the error. Expected: it names a connection error or a page, not a missing tool.
- [ ] **Step 4:** Commit only if `run-section.sh` changed:

```bash
git add docs/testing/cli-run/run-section.sh
git commit -m "fix(cli-run): settings flag proven by the isolation probe"
```

### Task 5: Archive and clear the Dec 4 site

**Files:** none in the repo.

- [ ] **Step 1:** List the site's volumes: `docker volume ls | grep site-2791f78f`. Note the list for the operator's report.
- [ ] **Step 2:** Archive: `tar czf ~/cu-runs/cu-test-2026-12-04.tar.gz -C ~ cu-test`. Expected: the file exists and `tar tzf` lists `cu-test/site/`.
- [ ] **Step 3:** Stop and remove the site from its own folder: `docker compose down -v` in `~/cu-test/site`. Then `rm -rf ~/cu-test`.
- [ ] **Step 4:** Check: `docker ps -a | grep -c site-2791f78f` prints 0. `ss -ltn | grep -E ':(8081|8444) '` prints nothing. `~/cu-test` does not exist. `~/cu-runs/` is unchanged apart from the new archive.

### Task 6: Release 0.1.21 and 0.1.22

**Files:**
- Modify: the eight `package.json` files the 0.1.20 version commit changed (`git show --stat v0.1.20`).

- [ ] **Step 1:** Ask the operator to approve merging `docs/cli-checklist-run` into local `main`. Then the kit is inside the 0.1.21 tag, and the tester's checkout can be that tag. Merge with `--no-ff` only after a clear yes. Run `pnpm make:changelog` after the merge and commit `apps/web/src/landing/changelog.json`.
- [ ] **Step 2:** On main, commit `chore: version 0.1.21` with the eight version fields set to `0.1.21`. Push. Check the origin SHA.
- [ ] **Step 3:** `OPENLDR_RELEASE_KEY_FILE=~/.openldr-release-keys/openldr-release-key.pkcs8 DOCKER_CONTEXT=default pnpm release --dry-run`. Expected: every precondition passes.
- [ ] **Step 4:** Run the same without `--dry-run`, in the background, with its output in the scratchpad.
- [ ] **Step 5:** Check the release. GitHub release `v0.1.21` has 15 assets. Both signatures (`SHA256SUMS`, `IMAGES`) verify against the trusted key. The six image digests on GHCR equal the signed ones.
- [ ] **Step 6:** Repeat steps 2 to 5 for `0.1.22`.

### Task 7: Probe `openldr mcp` through an install

**Files:** none in the repo. Notes go in the Task 9 results file.

- [ ] **Step 1:** Install 0.1.21 as row A2 says, into `~/cu-test/site` on 8081/8444. Make the first admin with a setup code, using test values written to `~/cli-run/probe-login.txt` (mode 600). Sign the CLI in as the guide "CLI access" says.
- [ ] **Step 2:** Run `claude -p` with an MCP config that holds only `openldr-site` (`~/cu-test/site/openldr mcp`), and this prompt: "Call search_commands for 'whoami', then run whoami, and report the output." Expected: it names the admin.
- [ ] **Step 3:** If it fails, record why. The run then uses the shell `openldr` for that install, and `CLI-RUN-BRIEF.md` says so. Commit that change.
- [ ] **Step 4:** Remove the probe install as in Task 5 step 3, and delete `~/cli-run/probe-login.txt`. Check that ports 8081 and 8444 are free and `~/cu-test` is gone.
- [ ] **Step 5:** The tester installs central in section R and the standalone launcher in section W. Their MCP servers are checked there. A server that fails to start shows in that section's output, and the tester falls back to the shell `openldr`.

### Task 8: The full run

**Files:** none in the repo during the run.

- [ ] **Step 1:** Make the tester's checkout: `git worktree add ~/cli-run/checkout v0.1.21`. Set `CLI_RUN_CHECKOUT=~/cli-run/checkout`.
- [ ] **Step 2:** Start `~/cli-run/checkout/docs/testing/cli-run/run-all.sh` in the background, with output to `~/cli-run/run-all.out`.
- [ ] **Step 3:** When woken, check with `CU_RUNS_DIR=~/cli-run docs/testing/vscreen/cu-watch`. Do not poll. Stop a STALLED tester by the section's own PID, never by command line. Restart its section with `run-section.sh <letter>`.
- [ ] **Step 4:** When `run-all.sh` ends, check that `results.mjs totals` shows no `missing` IDs. Rerun any section with missing IDs.

### Task 9: Results into the repo

**Files:**
- Create: `docs/testing/cli-run-2026-12.md`

- [ ] **Step 1:** Copy `~/cli-run/results.md` to `docs/testing/cli-run-2026-12.md`. Fill its Dec 4 column with `results.mjs dec4 <file> docs/testing/computer-use-checklist.md`. Run `results.mjs totals <file> <checklist> ~/cli-run/claude-cli.log` and write the totals into its "Where a run is" block.
- [ ] **Step 2:** Show the operator every line `secretLines` and `secretLinesInLog` list. Change those to a description before going on. Kept screenshots are checked by eye.
- [ ] **Step 3:** Add a section "Compared with Dec 4": one line per row whose score differs, with the reason. Say which rows used the shell instead of MCP because their install or sign-in happened inside the same section, and which rows the MCP search missed. For a row that improved, name the fix commit from `git log --oneline v0.1.19..v0.1.21`.
- [ ] **Step 4:** Add "What this run did not show": the probe notes from Tasks 4 and 7, and anything the run could not prove.
- [ ] **Step 5:** Commit on the branch, publish the file as a page for the phone, and ask the operator to approve a merge.

```bash
git add docs/testing/cli-run-2026-12.md
git commit -m "docs(testing): results of the checklist run through the CLI"
```
