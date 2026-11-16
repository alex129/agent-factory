#!/bin/bash
# harness/hooks/block-verification.sh
# Blocks verification commands (tests, typecheck, linters) for reviewer, explore,
# curator and revert-planner. Verification is the leader's responsibility — these roles never
# run the block-level gate. A single test run per cycle saves 4-8 minutes.
# Fails closed: a missing helper library or a missing jq denies the command.

source "$(dirname "${BASH_SOURCE[0]}")/lib/verification-patterns.sh" || exit 2
require_jq

INPUT=$(cat)
CMD=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // empty') || exit 2

if [ -z "$CMD" ]; then
  exit 0
fi

NORMALIZED=$(normalize_command "$CMD")

# The binding's formatter in write mode FIXES formatting; it is not a gate.
if is_binding_formatter_run "$CMD"; then
  exit 0
fi

if is_blocked_verification "$NORMALIZED"; then
  cat >&2 <<EOF
Blocked: verification commands are the leader's responsibility, not this agent's.

Command rejected: $CMD

The leader runs tests/typecheck/linters exactly once per cycle, after all
implementer batches complete. Do NOT verify your own work.

If a test fails, the leader will relaunch the implementer with the failure
output. You do not need to run tests preemptively.
EOF
  exit 2
fi

exit 0
