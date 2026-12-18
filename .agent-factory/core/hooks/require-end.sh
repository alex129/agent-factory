#!/usr/bin/env bash

INPUT=$(cat) || exit 0
command -v jq >/dev/null 2>&1 || exit 0

ACTIVE=$(printf '%s' "$INPUT" | jq -r '.stop_hook_active // false' 2>/dev/null) || exit 0
[ "$ACTIVE" != "true" ] || exit 0

ROOT=$(printf '%s' "$INPUT" | jq -r '.cwd // empty' 2>/dev/null)
ROOT="${ROOT:-.}"
ROOT=$(git -C "$ROOT" rev-parse --show-toplevel 2>/dev/null || printf '%s' "$ROOT")

METRICS="$ROOT/.agent-runs/metrics_none.md"
[ -f "$METRICS" ] || exit 0

TRANSCRIPT=$(printf '%s' "$INPUT" | jq -r '.transcript_path // empty' 2>/dev/null)
[ -n "$TRANSCRIPT" ] && [ -r "$TRANSCRIPT" ] || exit 0
grep -q 'metrics_none\.md' "$TRANSCRIPT" 2>/dev/null || exit 0

RUN_STATE="$ROOT/.agent-factory/bin/run-state.mjs"
[ -f "$RUN_STATE" ] || exit 0
(cd "$ROOT" && node "$RUN_STATE" check-run >/dev/null 2>&1)
[ $? -ne 2 ] || exit 0

END_LINE=$(grep '^end ' "$METRICS" | tail -n 1)
if [ -n "$END_LINE" ]; then
  (cd "$ROOT" && node "$RUN_STATE" check-end) || exit 2
  exit 0
fi

PHASE=$(awk '
  $2 == "start" { delete open[$1]; open[$1] = ++n }
  $2 == "end" { delete open[$1] }
  END {
    for (p in open) if (open[p] > best) { best = open[p]; last = p }
    print last
  }
' "$METRICS")

echo "The run has not reached its end: .agent-runs/metrics_none.md has no \`end\` line (last phase started and not ended: ${PHASE:-none}). Steps 7.5, 7.8, 8–9 and 10 run at every size and with every exemption. Continue from that phase and write \`end <reason>\` at step 10 (or \`end early\` / \`end needs-decision\` on a step-5 stop)." >&2
exit 2
