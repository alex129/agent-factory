#!/bin/bash
# harness/hooks/block-verification.sh
# Blocks verification commands (tests, typecheck, linters, formatters) for the implementer.
# Rationale: verification is the leader's responsibility — implementer focuses on writing code.
# A single test run per cycle saves 4-8 minutes on backend tasks.

INPUT=$(cat)
CMD=$(echo "$INPUT" | jq -r '.tool_input.command // empty')

if [ -z "$CMD" ]; then
  exit 0
fi

# Normalize: strip leading "cd ... && " and similar wrappers so the regex can match
# the real command. We also strip any leading env-var assignments like "FOO=bar pnpm test".
NORMALIZED=$(echo "$CMD" | sed -E 's/^[[:space:]]*cd[[:space:]]+[^&]+[[:space:]]*&&[[:space:]]*//' | sed -E 's/^([A-Z_][A-Z0-9_]*=[^[:space:]]+[[:space:]]+)+//')

# Allow the Biome auto-formatter in WRITE mode — it FIXES formatting, it is not a pass/fail gate.
# Read-only `biome check`/`biome ci`/`biome lint` (without --write) stay blocked below: those are
# the leader's once-per-cycle verification.
if echo "$NORMALIZED" | grep -Eq 'biome([[:space:]]|$).*--write'; then
  exit 0
fi

# Pattern of verification commands to block.
# Each alternative is anchored at the start (^) or after a pipeline/and (|, &&, ;)
# to avoid false positives inside strings or comments.
BLOCK_PATTERN='(^|[|;&[:space:]])(tsc([[:space:]]|$)|pnpm[[:space:]]+ts-check|pnpm[[:space:]]+(--filter[[:space:]]+[^[:space:]]+[[:space:]]+)?(test|test:[^[:space:]]*)|npm[[:space:]]+(run[[:space:]]+)?(test|test:[^[:space:]]*)|npx[[:space:]]+(jest|vitest|tsc|eslint|biome|prettier)|jest([[:space:]]|$)|vitest([[:space:]]|$)|biome[[:space:]]+(check|ci|lint)|eslint([[:space:]]|$)|prettier[[:space:]]+--(check|write)|pytest([[:space:]]|$)|cargo[[:space:]]+test|go[[:space:]]+test|mypy([[:space:]]|$)|ruff[[:space:]]+check)'

if echo "$NORMALIZED" | grep -E "$BLOCK_PATTERN" > /dev/null; then
  cat >&2 <<EOF
Blocked: verification commands are the leader's responsibility, not the implementer's.

Command rejected: $CMD

The leader runs tests/typecheck/linters exactly once per cycle, after all
implementer batches complete. Do NOT try to verify your own work — focus on
writing code that follows the conventions in the context digest.

If a test fails, the leader will relaunch you with the failure output and ask
you to fix it. You do not need to run tests preemptively.
EOF
  exit 2
fi

exit 0
