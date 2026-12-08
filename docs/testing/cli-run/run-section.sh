#!/usr/bin/env bash
# Runs one checklist section of the run through the CLI, as one unattended claude -p session.
#   run-section.sh <letter>            run it; exits with claude's exit code (124 on time-out)
#   run-section.sh <letter> --print    print the MCP config, the command and the prompt; run nothing
# Environment: CLI_RUN_HOME (~/cli-run), CU_TEST (~/cu-test), CLI_RUN_CHECKOUT (this repo),
# CLAUDE_BIN (claude).
set -euo pipefail

letter="${1:?usage: run-section.sh <letter> [--print]}"
mode="${2:-run}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export CLI_RUN_HOME="${CLI_RUN_HOME:-$HOME/cli-run}"
export CU_TEST="${CU_TEST:-$HOME/cu-test}"
export CLI_RUN_CHECKOUT="${CLI_RUN_CHECKOUT:-$(cd "$here/../../.." && pwd)}"
claude_bin="${CLAUDE_BIN:-claude}"

if [ ! -f "$CLI_RUN_HOME/results.md" ] && [ -n "$(ls -A "$CLI_RUN_HOME/attempts" 2>/dev/null)" ]; then
  echo "stopped: $CLI_RUN_HOME/results.md is missing but an earlier run was started ($CLI_RUN_HOME/attempts). Restore results.md, or move attempts/ aside for a new run." >&2
  exit 5
fi
mkdir -p "$CLI_RUN_HOME/evidence" "$CLI_RUN_HOME/browser" "$CLI_RUN_HOME/browser-2"
checklist="$CLI_RUN_CHECKOUT/docs/testing/computer-use-checklist.md"
[ -f "$CLI_RUN_HOME/results.md" ] || node "$here/results.mjs" init "$checklist" "$CLI_RUN_HOME/results.md"
# The tester reads this copy: the checklist without the Dec 4 Claude and Codex columns.
node "$here/results.mjs" strip "$checklist" "$CLI_RUN_HOME/checklist.md"

config="$CLI_RUN_HOME/mcp-$letter.json"
node "$here/section.mjs" config "$letter" > "$config"
prompt="$(node "$here/section.mjs" prompt "$letter")"
limit="$(node "$here/section.mjs" minutes "$letter")"

args=(
  -p "$prompt"
  --model claude-sonnet-5-5
  --setting-sources project
  --mcp-config "$config" --strict-mcp-config
  --add-dir "$CLI_RUN_CHECKOUT"
  --allowedTools "Bash Read Write Edit Glob Grep mcp__cu-browser mcp__cu-browser-2 mcp__openldr-site mcp__openldr-central"
)
# ~/cu-test must not exist before A2 (the preflight checks it), so add it only once it does.
if [ -d "$CU_TEST" ]; then args+=(--add-dir "$CU_TEST"); fi

if [ "$mode" = "--print" ]; then
  cat "$config"
  echo "---"
  echo "timeout -k 2m ${limit}m $claude_bin -p <prompt> ${args[*]:2}"
  echo "---"
  printf '%s\n' "$prompt"
  exit 0
fi

if [ "$limit" -eq 0 ]; then
  echo "section $letter has no unscored row"
  exit 0
fi

cd "$CLI_RUN_HOME"
# Note the attempt before it starts, so a retry after a crash in the first row gets the recovery note.
mkdir -p "$CLI_RUN_HOME/attempts"
echo "$(date +%Y-%m-%dT%H:%M:%S)" >> "$CLI_RUN_HOME/attempts/$letter"
echo "$(date +%Y-%m-%dT%H:%M:%S) section $letter start, limit ${limit}m" >> "$CLI_RUN_HOME/section-$letter.out"
set +e
timeout -k 2m "${limit}m" "$claude_bin" "${args[@]}" < /dev/null >> "$CLI_RUN_HOME/section-$letter.out" 2>&1
code=$?
set -e
echo "$(date +%Y-%m-%dT%H:%M:%S) section $letter end, exit $code" >> "$CLI_RUN_HOME/section-$letter.out"
exit "$code"
