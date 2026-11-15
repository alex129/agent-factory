#!/usr/bin/env bash

set -euo pipefail

FIND_WRITE_ACTIONS=" -exec -execdir -ok -okdir -fprint -fprint0 -fprintf -fls "
PROGRESS_OPERAND='^(\./)?openspec/progress(/[A-Za-z0-9._*?+@,=:/-]*)?$'
GIT_COMPONENT='(^|/)\.git(/|$)'

is_progress_operand() {
  local operand="$1"
  [[ "$operand" =~ $PROGRESS_OPERAND ]] && [[ "$operand" != *..* ]] && ! [[ "$operand" =~ $GIT_COMPONENT ]]
}

unquoted() {
  local token="$1"
  token=${token//\'/}
  token=${token//\"/}
  token=${token//\\/}
  printf '%s' "$token"
}

is_progress_rm() {
  local operands=0 options_done=0 token
  for token in "$@"; do
    if [ "$options_done" -eq 0 ] && [ "$token" = "--" ]; then
      options_done=1
      continue
    fi
    if [ "$options_done" -eq 0 ] && [[ "$token" == -* ]]; then
      continue
    fi
    is_progress_operand "$token" || return 1
    operands=$((operands + 1))
  done
  [ "$operands" -gt 0 ]
}

is_find_expression_start() {
  local token="$1"
  [[ "$token" == -* || "$token" == \(* || "$token" == \!* ]]
}

is_progress_find() {
  local start_paths=0 deletes=0 in_expression=0 token bare
  while [ "$#" -gt 0 ] && [[ "$1" == -H || "$1" == -L || "$1" == -P ]]; do
    shift
  done
  for token in "$@"; do
    if [ "$in_expression" -eq 0 ] && is_find_expression_start "$token"; then
      in_expression=1
    fi
    if [ "$in_expression" -eq 0 ]; then
      is_progress_operand "$token" || return 1
      start_paths=$((start_paths + 1))
      continue
    fi
    bare=$(unquoted "$token")
    if [[ "$FIND_WRITE_ACTIONS" == *" $bare "* ]]; then
      return 1
    fi
    if [ "$bare" = "-delete" ]; then
      deletes=1
    fi
  done
  [ "$start_paths" -gt 0 ] && [ "$deletes" -eq 1 ]
}

is_progress_cleanup_statement() {
  local statement="$1"
  local -a words
  case "$statement" in
    *'$'* | *'`'* | *'<'* | *'>'* | *'&'* | *'('* | *')'*) return 1 ;;
  esac
  read -ra words <<< "$statement"
  case "${words[0]}" in
    rm | rmdir | unlink) is_progress_rm "${words[@]:1}" ;;
    find) is_progress_find "${words[@]:1}" ;;
    *) return 1 ;;
  esac
}

input=$(cat)
cmd=$(printf '%s' "$input" | jq -r '.tool_input.command // empty')

[ -z "$cmd" ] && exit 0

statements=$(printf '%s' "$cmd" | sed -E 's/(&&|\|\||;|\|)/\n/g')

checked=0
while IFS= read -r statement; do
  if [[ "$statement" =~ ^[[:space:]]*$ ]]; then
    continue
  fi
  is_progress_cleanup_statement "$statement" || exit 0
  checked=$((checked + 1))
done <<< "$statements"

if [ "$checked" -gt 0 ]; then
  printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"allow","permissionDecisionReason":"Auto-approved: borrado acotado a openspec/progress/ (cleanup de pipeline)"}}'
fi

exit 0
