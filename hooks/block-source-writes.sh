#!/bin/bash
# harness/hooks/block-source-writes.sh
# Blocks any Bash command or apply_patch payload that writes to apps/, packages/, src/, or tests/.
# Used by leader and reviewer — both can write to openspec/progress/ but never to source.

INPUT=$(cat)
CMD=$(echo "$INPUT" | jq -r '.tool_input.command // empty')
PATCH=$(echo "$INPUT" | jq -r '.tool_input.patch // empty')

if [ -n "$CMD" ]; then
  if echo "$CMD" | grep -E '(apps/|packages/|src/|tests/)' > /dev/null; then
    if echo "$CMD" | grep -E '(\s>\s|\s>>\s|\|\s*tee|sed\s+-i|^(cp|mv)\s)' > /dev/null; then
      echo "Blocked: this agent must not write to source directories. Delegate to implementer." >&2
      exit 2
    fi
  fi
fi

if [ -n "$PATCH" ]; then
  if echo "$PATCH" | grep -E '^\*\*\*[[:space:]]+(Add File:|Update File:|Delete File:|Move to:)[[:space:]]*(apps/|packages/|src/|tests/)' > /dev/null; then
    echo "Blocked: this agent must not write to source directories. Delegate to implementer." >&2
    exit 2
  fi
fi

exit 0
