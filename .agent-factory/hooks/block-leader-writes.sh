#!/bin/bash
# harness/hooks/block-leader-writes.sh
INPUT=$(cat)
CMD=$(echo "$INPUT" | jq -r '.tool_input.command // empty')

if [ -z "$CMD" ]; then
  exit 0
fi

if echo "$CMD" | grep -E '(apps/|packages/|src/|tests/)' > /dev/null; then
  if echo "$CMD" | grep -E '(\s>\s|\s>>\s|\|\s*tee|sed\s+-i|^(cp|mv)\s)' > /dev/null; then
    echo "Blocked: leader must not write to source directories. Delegate to implementer." >&2
    exit 2
  fi
fi

exit 0