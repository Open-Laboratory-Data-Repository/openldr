#!/usr/bin/env bash
# Runs every checklist section in order, one run-section.sh each.
#   run-all.sh [--from <letter>]
# Starts at --from, or at the first section with an unscored row.
# Stops with exit 3 when a root row (A1 to A5) is scored FAIL or BUG.
# Stops with exit 1 when a section is still unfinished after two tries, or when a row's line in the
# results file is gone or broken. Prints the totals at every stop.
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
if [ ! -f "$results" ]; then
  node "$here/results.mjs" init "$checklist" "$results" || fail "could not make $results"
fi

check() {
  local r d
  r="$(node "$here/results.mjs" rootstop "$results" "$checklist")" || fail "results.mjs rootstop failed"
  if [ -n "$r" ]; then stop 3 "root row $r"; fi
  d="$(node "$here/results.mjs" damaged "$results" "$checklist")" || fail "results.mjs damaged failed"
  if [ -n "$d" ]; then stop 1 "damaged results rows $d (fix those lines in $results, then run again)"; fi
}

letters="$(node "$here/results.mjs" sections "$checklist" | cut -d' ' -f1)" || fail "results.mjs sections failed"
[ -n "$letters" ] || fail "no sections in $checklist"
if [ -n "$from" ] && ! grep -qx "$from" <<< "$letters"; then fail "no section $from"; fi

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
