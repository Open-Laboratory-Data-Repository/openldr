# Tester brief: read this first

You are testing OpenLDR CE by using it, the way a person would, and scoring every row of
`docs/testing/computer-use-checklist.md`. Read this page, then the checklist's opening sections
("How a run works", "Scores", "Before each run", "Where a run is"), then start at row A1.

## 0. Where you work

- Your checkout is `/home/fredrick/Projects/Repositories/openldr_ce` at the commit the first message
  names. It holds this brief, the checklist, the kit and the fixtures. Do not switch branches or
  pull.
- OpenLDR itself is installed from the signed 0.1.19 release, with the installer as the checklist
  says, never built from this checkout. The fixture files in `examples/` and
  `apps/web/public/docs-samples/` in this checkout must match release 0.1.19; the checklist's
  preflight checks it with `git diff`.

## 1. Check who you are

- Claude testers run on Claude Sonnet 5.5 (`claude-sonnet-5-5`). Codex testers run on GPT-6.2 Sol
  (`gpt-6.2-sol`). The operator chooses the model when starting your session (section 6) and names
  it in the first message. If the first message names another model, or none, stop and say so: the
  run does not count.
- Write your model ID, the start time and the OpenLDR version in "Where a run is", in your own
  column. Claude writes only in the Claude column, Codex only in the Codex column.

## 2. How you act

| To do this | Use this | Never |
|------------|----------|-------|
| Anything in Studio or another web page | The browser tool `cu-browser`: click, type, read the page. For a second browser or a second PC (C8, P1, W5), `cu-browser-2` | Call the API yourself, or use any other browser |
| A command a guide gives (install, `openldr ...`, the webhook `curl`, backup) | Your own shell, with exactly the guide's command, changing only the values the guide says to fill in | Write your own scripts or code |
| The desktop app's window and tray (section V) | The virtual screen kit below, and nothing else | Start the desktop app any other way |
| Loading data | Only the files in `docs/testing/fixtures/README.md` | Make up your own data files |

About the two browsers. Both testers get the same ones. They reach only this computer on the test
ports, and every other address is blocked. They go past the certificate warning of a self-signed
install by themselves: the install guide says to check you opened your own install and then go past
it, and the address you opened is that check. They have no window, so you read and act on the page
through the tool. Not one of these is a reason to score a row FAIL. If a tool is missing from your
session, stop and say so: the run does not count.

The one file writing you may do: your own column, "Where a run is", in the checklist, your progress
log and your evidence folder (section 5). Editing those is not "your own code".

Do not read OpenLDR's source code to find an answer, and do not use its databases in a way no guide
describes. The guides are what a real person has: Studio's in-app guides (the book icon) and the
website docs in `apps/web/src/docs/0.1.8/en/`.

The operator does not help during a run. If a row needs the operator, score it FAIL for you.

## 3. The virtual screen (section V only)

The desktop app runs on an invisible second screen, so nothing reaches the operator's own desktop.
You see it with screenshots and act on it with clicks and keys. Run every command from the checkout
root. The kit is `docs/testing/vscreen/vscreen` (below, `vscreen`).

| Command | What it does |
|---------|--------------|
| `vscreen start` | Starts the screen (1600 x 1000), a window manager and a tray at the top right |
| `vscreen run <command...>` | Starts a program on the screen. Start the desktop app only this way |
| `vscreen shot` | Takes a screenshot and prints the path of a PNG. Open that image and look at it |
| `vscreen click X Y` | Left click at pixel X, Y of the last screenshot (from the top left) |
| `vscreen dclick X Y` / `vscreen rclick X Y` | Double click / right click (a right click on a tray icon opens its menu) |
| `vscreen type 'text'` | Types text where the cursor is. Click into the field first |
| `vscreen key NAME` | Presses a key or combination: `Return`, `Escape`, `Tab`, `ctrl+shift+l`, `alt+F4` |
| `vscreen status` / `vscreen stop` | Says whether it runs / stops everything it started |

A worked example:

```sh
docs/testing/vscreen/vscreen start
docs/testing/vscreen/vscreen run xmessage -center "hello"
docs/testing/vscreen/vscreen shot        # prints .../shots/shot-HHMMSS.png: open that image
# Find the "okay" button in the image and read its pixel position, X across and Y down.
docs/testing/vscreen/vscreen click X Y   # with the numbers you read
docs/testing/vscreen/vscreen shot        # open it: the window is gone
docs/testing/vscreen/vscreen stop
```

The position always comes from the screenshot you just took. The same window lands in a different
place when its text, the screen or the app changes.

Rules for the screen:

- Take a screenshot before every click and after every action, and look at it. Never click from
  memory: windows move.
- Each `vscreen` call can be a separate short shell command; the screen keeps running between them.
- Start the screen at V2 and stop it at V8. Before V8 removes the app, quit it from its tray and
  check its own OpenLDR has stopped (its process is gone and its port no longer answers).
  `vscreen stop` then stops the screen and anything you started with `vscreen run`.
- V7 makes the app start at sign-in by writing `~/.config/autostart/openldr-desktop.desktop` in the
  operator's real home folder. The operator has no such file before the run. After V7 it must be
  gone again; if it is not, remove it and score BUG.
- If a window from the kit ever appears on the operator's real screen, stop, close it, and write it
  in your notes: the kit is meant to prevent that.

## 4. Show you are alive, and never wait blindly

The operator watches your progress log to see whether you are working or stuck. Keep it current.

- Your log is `~/cu-runs/claude.log` or `~/cu-runs/codex.log` (make `~/cu-runs` if it is missing).
  Add one line per event, oldest first, each starting with the time from `date +%Y-%m-%dT%H:%M:%S`:
  - `<time> START <row>` when you begin a row;
  - `<time> WAIT <row> <what you wait for> (<how you checked it is alive>)` at least every
    5 minutes while you wait for anything (an install, an import, a page, a sync);
  - `<time> END <row> <PASS|FAIL|BUG|BLOCKED>` when you score it;
  - `<time> RUN-END <total score>` when the whole run is done.
- Never wait without a limit. Before waiting again, check that the thing you wait for is still
  alive: the process is running (`ps -p <pid>`), the container is up (`docker ps`), the page still
  answers, the log still grows. A dead or silent process is not waited on: stop it if it is yours,
  write what you saw, and score the row (FAIL, or BUG when OpenLDR is at fault).
- A row's time limit is in the checklist (15 minutes; 90 for E9 and E10). Past it, stop and score.

The operator, or a watching session, runs `docs/testing/vscreen/cu-watch`. It shows each tester's
row, minutes on it and minutes since the last log line, and marks STALLED after 10 quiet minutes or
when a row runs past its limit.

## 5. Scoring and keeping your place

- Score every row in your column as the checklist's "Scores" table says: `PASS`, `FAIL: ...`,
  `BUG: ...`, `BLOCKED by <id> (<cause>)`.
- A BUG note says what you did, where, and the exact message you saw. Take a screenshot of it and
  keep it in your evidence folder, `~/cu-runs/<claude|codex>-evidence/`, named after the row (for
  example `F14-specimen.png`). Name the file in your note.
- Keep secrets out of everything you write or keep: passwords (C1, C7, R6), client secrets and keys
  (R1, R11, C9). Never put them in a score cell, the progress log, a relay message or a kept
  screenshot. Describe them ("the temporary password was shown once") instead.
- After each row, update "Last row done" in "Where a run is". If your session stops (a power cut, a
  crash), the next session reads that line and carries on from the next row.
- Do not change the checklist's rows, the fixtures or the kit. If something in them is wrong, write
  it in your notes and carry on.

## 6. First message for each tester

The operator starts each session in `/home/fredrick/Projects/Repositories/openldr_ce`, choosing the
model at launch: Claude with `claude --model claude-sonnet-5-5`, Codex with `codex -m gpt-6.2-sol`.
Then one of these messages, word for word, with the commit and the model filled in.

A new run:

> You are the tester for an OpenLDR CE computer-use run, on model <model ID>. The operator approves
> this new run. Read docs/testing/TESTER-BRIEF.md at commit <commit> and do exactly what it says.
> Your column in docs/testing/computer-use-checklist.md is the <Claude|Codex> column. Do the
> preflight in "Before each run", then run the checklist from row A1 to the end, scoring every row.
> Do not ask me for help: anything that needs me scores FAIL.

A resumed run, after a crash or a power cut:

> You are resuming an OpenLDR CE computer-use run, on model <model ID>. Read
> docs/testing/TESTER-BRIEF.md at commit <commit> and do exactly what it says. Your column in
> docs/testing/computer-use-checklist.md is the <Claude|Codex> column. Do not do the preflight
> again and do not start at A1. Read "Where a run is" and your progress log, find the first row
> with no score, check what that row may have changed before it stopped (and that the run's folders
> under ~/cu-test still match what is recorded), then carry on from it to the end. Do not ask me for
> help: anything that needs me scores FAIL.
