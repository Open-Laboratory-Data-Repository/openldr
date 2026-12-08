#!/usr/bin/env bash
# Runs every checklist section in order, one run-section.sh each.
#   run-all.sh [--from <letter>]
# Starts at --from, or at the first section with an unscored row.
# Stops with exit 3 when a root row (A1 to A5) is scored FAIL or BUG.
# Stops with exit 4 when the tester wrote "Stopped at" (a preflight gap, for example).
# Stops with exit 1 when a section is still unfinished after two tries, or when the results file
# has a gone, broken, duplicate or unknown-score row. Prints the totals at every stop.
# Its own log is $CLI_RUN_HOME/runner.txt (not .log, so cu-watch reads only the tester's log).
set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export CLI_RUN_HOME="${CLI_RUN_HOME:-$HOME/cli-run}"
export CU_TEST="${CU_TEST:-$HOME/cu-test}"
export CLI_RUN_CHECKOUT="${CLI_RUN_CHECKOUT:-$(cd "$here/../../.." && pwd)}"
run_section="${RUN_SECTION:-$here/run-section.sh}"
checklist="$CLI_RUN_CHECKOUT/docs/testing/computer-use-checklist.md"
results="$CLI_RUN_HOME/results.md"
from=""
if [ "${1:-}" = "--from" ]; then from="${2:?--from needs a letter}"; fi

mkdir -p "$CLI_RUN_HOME"
say() { echo "$*"; echo "$(date +%Y-%m-%dT%H:%M:%S) $*" >> "$CLI_RUN_HOME/runner.txt"; }
fail() { say "stopped: $*"; exit 1; }
show_totals() { node "$here/results.mjs" totals "$results" "$checklist" "$CLI_RUN_HOME/claude-cli.log"; }
stop() { local code="$1"; shift; say "stopped: $*"; show_totals; exit "$code"; }

[ -f "$checklist" ] || fail "no checklist at $checklist"
if [ ! -f "$results" ] && [ -n "$(ls -A "$CLI_RUN_HOME/attempts" 2>/dev/null)" ]; then
  fail "$results is missing but an earlier run was started ($CLI_RUN_HOME/attempts). Restore results.md, or move attempts/ aside for a new run."
fi
if [ ! -f "$results" ]; then
  node "$here/results.mjs" init "$checklist" "$results" || fail "could not make $results"
fi

check() {
  local r d s
  d="$(node "$here/results.mjs" problems "$results" "$checklist")" || fail "results.mjs problems failed"
  if [ -n "$d" ]; then stop 1 "results file problems: $d (fix those lines in $results, then run again)"; fi
  r="$(node "$here/results.mjs" rootstop "$results" "$checklist")" || fail "results.mjs rootstop failed"
  if [ -n "$r" ]; then stop 3 "root row $r"; fi
  s="$(node "$here/results.mjs" stopped "$results")" || fail "results.mjs stopped failed"
  # The reason itself stays in results.md; it is not copied into runner.txt.
  if [ -n "$s" ]; then stop 4 "the tester wrote \"Stopped at\" in $results; read the reason there"; fi
}

letters="$(node "$here/results.mjs" sections "$checklist" | cut -d' ' -f1)" || fail "results.mjs sections failed"
[ -n "$letters" ] || fail "no sections in $checklist"
if [ -n "$from" ] && ! grep -qx "$from" <<< "$letters"; then fail "no section $from"; fi

if [ -n "$from" ]; then
  for letter in $letters; do
    [ "$letter" = "$from" ] && break
    todo="$(node "$here/results.mjs" unscored "$results" "$checklist" "$letter")" || fail "results.mjs unscored failed"
    if [ -n "$todo" ]; then fail "section $letter has unscored rows before $from"; fi
  done
fi

started=""
if [ -z "$from" ]; then started="yes"; fi
for letter in $letters; do
  if [ "$letter" = "$from" ]; then started="yes"; fi
  [ -n "$started" ] || continue
  check
  todo="$(node "$here/results.mjs" unscored "$results" "$checklist" "$letter")" || fail "results.mjs unscored failed"
  [ -n "$todo" ] || continue
  for try in 1 2; do
    say "section $letter try $try start: $todo"
    "$run_section" "$letter"
    say "section $letter try $try end, exit $?"
    check
    todo="$(node "$here/results.mjs" unscored "$results" "$checklist" "$letter")" || fail "results.mjs unscored failed"
    [ -n "$todo" ] || break
    if [ "$try" = 2 ]; then stop 1 "section $letter unfinished after 2 tries"; fi
  done
done
say "run finished"
show_totals
