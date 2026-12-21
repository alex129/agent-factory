#!/bin/bash

source "$(dirname "${BASH_SOURCE[0]}")/lib/verification-patterns.sh" || exit 2
require_jq

INPUT=$(cat)
CMD=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // empty') || exit 2

if [ -z "$CMD" ]; then
  exit 0
fi

NORMALIZED=$(normalize_command "$CMD")

# The Biome auto-formatter in WRITE mode FIXES formatting; it is not a gate.
if is_biome_write "$CMD"; then
  exit 0
fi

if is_blocked_verification "$NORMALIZED"; then
  cat >&2 <<EOF
Blocked: verification commands belong to the verify-runner, not this agent.

Command rejected: $CMD

The orchestrator launches one verify-runner per touched environment, after all
developer launches complete; it runs the tests/typecheck/linters and writes
its report under .agent-runs/. Read that report instead of running them.
EOF
  exit 2
fi

exit 0
