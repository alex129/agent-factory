#!/bin/bash
# harness/hooks/block-leader-writes.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib/project-root.sh" || exit 2
source "$(dirname "${BASH_SOURCE[0]}")/lib/project-binding.sh" || exit 2

INPUT=$(cat)
CMD=$(echo "$INPUT" | jq -r '.tool_input.command // empty')

if [ -z "$CMD" ]; then
  exit 0
fi

if echo "$CMD" | grep -E '(\s>\s|\s>>\s|\|\s*tee|sed\s+-i|^(cp|mv)\s)' > /dev/null; then
  if ! CODE_ROOTS=$(code_roots_pattern); then
    echo "Blocked: the code roots of the project binding cannot be read, so leader may not write. Delegate to implementer." >&2
    exit 2
  fi
  if [ -n "$CODE_ROOTS" ] && echo "$CMD" | grep -E "($CODE_ROOTS)" > /dev/null; then
    echo "Blocked: leader must not write to source directories. Delegate to implementer." >&2
    exit 2
  fi
fi

exit 0
