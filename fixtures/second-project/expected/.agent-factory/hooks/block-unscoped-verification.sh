#!/bin/bash
# harness/hooks/block-unscoped-verification.sh

source "$(dirname "${BASH_SOURCE[0]}")/lib/verification-patterns.sh" || exit 2
require_jq

INPUT=$(cat)
CMD=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // empty') || exit 2

if [ -z "$CMD" ]; then
  exit 0
fi

NORMALIZED=$(normalize_command "$CMD")

if is_binding_formatter_run "$CMD" || is_binding_scoped_check "$CMD"; then
  exit 0
fi

if is_blocked_verification "$NORMALIZED"; then
  SCOPED_CHECKS=$(binding_templates environments.scoped_checks | sed 's/^/  /')
  cat >&2 <<EOF
Blocked: this is not a scoped check. The implementer may run only, as a single
command with no chaining, pipes, redirects or substitutions, a scoped check of
the project binding (environments[].scoped_checks), each placeholder filled
with an explicit unit test file path:
${SCOPED_CHECKS:-  (the project binding declares none or cannot be read)}

Command rejected: $CMD

Scoped checks are feedback, not the gate. The leader runs the full block-level
verification once for the whole block. Unscoped runs, directory or glob paths,
extra flags, package selectors, the root type check, the package test scripts,
integration and e2e suites all belong to the leader.
EOF
  exit 2
fi

exit 0
