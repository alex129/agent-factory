#!/bin/bash
# harness/hooks/block-unscoped-verification.sh
# Implementer-only (Design 1). The implementer may run scoped checks as feedback
# but never the block-level gate. Allows, as single simple commands, only the
# commands the project binding declares:
#   each environments[].scoped_checks template, its placeholders filled with
#   explicit unit test file paths (a template with no placeholder as it is),
#   ci.format_files, its placeholders filled with explicit file paths.
# Everything block-verification.sh blocks stays blocked, plus the root type
# check, the package test/test:* scripts in any spelling, integration and e2e.
# Fails closed: a missing helper library, a missing jq or an unreadable binding
# allows none of the declared commands.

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
