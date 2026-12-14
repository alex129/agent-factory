#!/bin/bash

ROLE="$1"
case "$ROLE" in
  implementer | test-writer) ;;
  *)
    echo "Blocked: block-unscoped-runs needs its role as its first argument (implementer or test-writer), got '${ROLE}'." >&2
    exit 2
    ;;
esac

HOOK_DIR="$(dirname "${BASH_SOURCE[0]}")"
source "$HOOK_DIR/lib/verification-patterns.sh" || exit 2
require_jq

INPUT=$(cat)
CMD=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // empty') || exit 2

if [ -z "$CMD" ]; then
  exit 0
fi

if is_biome_write "$CMD"; then
  exit 0
fi

if ! is_blocked_verification "$(normalize_command "$CMD")"; then
  exit 0
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Blocked: node is not available, so this hook cannot inspect the command. Install node." >&2
  exit 2
fi

printf '%s' "$INPUT" | node "$HOOK_DIR/lib/scoped-runs.mjs" "$ROLE"
status=$?

if [ "$status" -eq 0 ]; then
  exit 0
fi
exit 2
