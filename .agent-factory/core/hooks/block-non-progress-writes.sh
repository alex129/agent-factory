#!/bin/bash

REPO_ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P) || exit 2

if ! command -v jq >/dev/null 2>&1; then
  echo "Blocked: jq is not available, so this hook cannot inspect the write. Install jq." >&2
  exit 2
fi

PROGRESS_PATH='^\.agent-runs/[^/].*$'
PATCH_TARGET='^\*\*\*[[:space:]]+(Add File:|Update File:|Delete File:|Move to:)[[:space:]]*'

INPUT=$(cat)
FILE_PATH=$(printf '%s' "$INPUT" | jq -r '.tool_input.file_path // .tool_input.notebook_path // empty') || exit 2
PATCH=$(printf '%s' "$INPUT" | jq -r '.tool_input.patch // empty') || exit 2
CMD=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // empty') || exit 2

is_progress_path() {
  local path="$1"
  path="${path#"$REPO_ROOT"/}"
  path="${path#./}"
  [[ "$path" =~ $PROGRESS_PATH ]] || return 1
  [[ "/$path/" != */../* ]] || return 1
  [[ "/$path/" != */.git/* ]]
}

deny() {
  cat >&2 <<EOF
Blocked: this role may write only under .agent-runs/. Write reports there; delegate code changes to the implementer.
Target rejected: $1
EOF
  exit 2
}

check_patch_targets() {
  local line target
  while IFS= read -r line; do
    [[ "$line" =~ $PATCH_TARGET ]] || continue
    target="${line#"${BASH_REMATCH[0]}"}"
    target="${target%$'\r'}"
    target="${target%"${target##*[![:space:]]}"}"
    is_progress_path "$target" || deny "$target"
  done <<< "$1"
}

if [ -n "$FILE_PATH" ]; then
  is_progress_path "$FILE_PATH" || deny "$FILE_PATH"
fi

if [ -n "$PATCH" ]; then
  check_patch_targets "$PATCH"
fi

if [[ "$CMD" == *apply_patch* ]]; then
  check_patch_targets "$CMD"
fi

exit 0
