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

END_LINE=$(grep '^end ' "$METRICS" | tail -n 1)
if [ -n "$END_LINE" ]; then
  REASON=$(printf '%s' "$END_LINE" | awk '{ print $2 }')
  ROUND_END=false
  grep -Eq '^round [0-9]+ (first|fix) end ' "$METRICS" && ROUND_END=true
  case "$REASON" in
    approved | stalled | needs-decision)
      [ "$ROUND_END" = "true" ] && exit 0
      echo "The run's \`$END_LINE\` line in .agent-runs/metrics_none.md has no evidence: the file has no \`round N first end\` or \`round N fix end\` line. Run the review panel (step 8; finalize appends the \`round … end\` line) and write the \`end\` line step 10 gives; \`end early\` is only for step 5's stops." >&2
      exit 2
      ;;
    early)
      grep -q '^implement start ' "$METRICS" || exit 0
      FAILURES=$(grep '^verificationFailures ' "$METRICS" | tail -n 1 | awk '{ print $2 }')
      [ "${FAILURES:-0}" -ge 2 ] 2>/dev/null && exit 0
      [ "$ROUND_END" = "true" ] && exit 0
      echo "The run's \`$END_LINE\` line in .agent-runs/metrics_none.md has no evidence: the file has \`implement start\`, a \`verificationFailures\` counter below 2 and no \`round … end\` line. Run the review panel (step 8; finalize appends the \`round … end\` line) and write the \`end\` line step 10 gives; \`end early\` is only for step 5's stops." >&2
      exit 2
      ;;
    *)
      exit 0
      ;;
  esac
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
