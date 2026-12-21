#!/usr/bin/env bash

INPUT=$(cat)

ROOT="${CLAUDE_PROJECT_DIR:-}"
if [ -z "$ROOT" ]; then
  CWD=$(printf '%s' "$INPUT" | jq -r '.cwd // empty' 2>/dev/null)
  ROOT=$(git -C "${CWD:-.}" rev-parse --show-toplevel 2>/dev/null) || exit 0
fi

RUN_STATE="$ROOT/.agent-factory/bin/run-state.mjs"
command -v node >/dev/null 2>&1 || exit 0
[ -f "$RUN_STATE" ] || exit 0

(cd "$ROOT" && node "$RUN_STATE" check-run >/dev/null 2>&1) && exit 0

HOOKS_DIR=$(dirname "${BASH_SOURCE[0]}")
REL_INPUT=$(printf '%s' "$INPUT" | jq --arg root "$ROOT/" '
  def rel: if type == "string" and startswith($root) then .[($root | length):] else . end;
  if (.tool_input | type) == "object" then
    .tool_input |= (
      (if has("file_path") then .file_path |= rel else . end)
      | (if has("notebook_path") then .notebook_path |= rel else . end)
    )
  else . end' 2>/dev/null) || REL_INPUT="$INPUT"
for HOOK in block-non-progress-writes.sh block-source-writes.sh; do
  printf '%s' "$REL_INPUT" | bash "$HOOKS_DIR/$HOOK" >/dev/null 2>&1
  if [ $? -eq 2 ]; then
    echo "Blocked: no run record for this branch (.agent-runs/metrics_none.md is missing or belongs to another branch), so no code can be written. Reply blocked naming the missing run record; the orchestrator starts it with node .agent-factory/bin/run-state.mjs init (orchestrator step 1) and relaunches you." >&2
    exit 2
  fi
done
exit 0
