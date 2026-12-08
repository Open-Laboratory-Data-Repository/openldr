#!/usr/bin/env bash
# Runs every checklist section in order, one run-section.sh each.
#   run-all.sh [--from <letter>]
# Starts at --from, or at the first section with an unscored row. Stops when a root row (A1 to A5)
# is scored FAIL or BUG, or when a section is still unfinished after two tries.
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
[ "${1:-}" = "--from" ] && from="${2:?--from needs a letter}"

mkdir -p "$CLI_RUN_HOME"
[ -f "$results" ] || node "$here/results.mjs" init "$checklist" "$results"
say() { echo "$*"; echo "$(date +%Y-%m-%dT%H:%M:%S) $*" >> "$CLI_RUN_HOME/runner.txt"; }
unscored() { node "$here/results.mjs" resume "$results" "$checklist" "$1"; }
root_stop() {
  local r; r="$(node "$here/results.mjs" rootstop "$results" "$checklist")"
  if [ -n "$r" ]; then say "stopped: root row $r"; exit 0; fi
}

started=""
[ -z "$from" ] && started="yes"
for letter in $(node "$here/results.mjs" sections "$checklist" | cut -d' ' -f1); do
  [ "$letter" = "$from" ] && started="yes"
  [ -n "$started" ] || continue
  root_stop
  [ -n "$(unscored "$letter")" ] || continue
  for try in 1 2; do
    say "section $letter try $try start"
    "$run_section" "$letter"
    say "section $letter try $try end, exit $?"
    root_stop
    [ -n "$(unscored "$letter")" ] || break
    if [ "$try" = 2 ]; then
      say "stopped: section $letter unfinished after 2 tries"
      exit 1
    fi
  done
done
say "run finished"
node "$here/results.mjs" totals "$results" "$checklist"
