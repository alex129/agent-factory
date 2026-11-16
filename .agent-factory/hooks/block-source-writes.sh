#!/bin/bash
# harness/hooks/block-source-writes.sh
# Blocks any Bash command or apply_patch payload that writes under a code root of the binding (code.roots).
# Used by leader and reviewer — both can write to openspec/progress/ but never to source.
# Fails closed: a missing helper library or an unreadable binding denies every write.

source "$(dirname "${BASH_SOURCE[0]}")/lib/project-root.sh" || exit 2
source "$(dirname "${BASH_SOURCE[0]}")/lib/project-binding.sh" || exit 2

INPUT=$(cat)
CMD=$(echo "$INPUT" | jq -r '.tool_input.command // empty')
PATCH=$(echo "$INPUT" | jq -r '.tool_input.patch // empty')
PATCH_FILE_HEADER='^\*\*\*[[:space:]]+(Add File:|Update File:|Delete File:|Move to:)[[:space:]]*'

block_source_write() {
  echo "Blocked: this agent must not write to source directories. Delegate to implementer." >&2
  exit 2
}

require_code_roots() {
  CODE_ROOTS=$(code_roots_pattern) && return
  echo "Blocked: the code roots of the project binding cannot be read, so this agent may not write. Delegate to implementer." >&2
  exit 2
}

if [ -n "$CMD" ]; then
  if echo "$CMD" | grep -E '(\s>\s|\s>>\s|\|\s*tee|sed\s+-i|^(cp|mv)\s)' > /dev/null; then
    require_code_roots
    if [ -n "$CODE_ROOTS" ] && echo "$CMD" | grep -E "($CODE_ROOTS)" > /dev/null; then
      block_source_write
    fi
  fi
fi

if [ -n "$PATCH" ]; then
  if echo "$PATCH" | grep -E "$PATCH_FILE_HEADER" > /dev/null; then
    require_code_roots
    if [ -n "$CODE_ROOTS" ] && echo "$PATCH" | grep -E "${PATCH_FILE_HEADER}($CODE_ROOTS)" > /dev/null; then
      block_source_write
    fi
  fi
fi

exit 0
