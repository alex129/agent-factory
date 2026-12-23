#!/bin/bash
# .agent-factory/core/hooks/block-source-writes.sh
# Blocks any Bash command or apply_patch payload that writes to a code root of .agent-factory/binding.json (code_roots).
# Without that file or with it unreadable, it blocks every write-shaped command and patch; reads pass.
# The Bash fence of the orchestrator and of every read-only role; never source. Optional first argument: the role it belongs to; with it, a call whose agent_type names another agent passes.
# One exception to the Bash rule: a command that is exactly one quoted-heredoc write into .agent-runs/
# (first line `cat > .agent-runs/<name>.md <<'WORD'` or `>>`, <name> only letters, digits, `_`, `.` and `-` with no `..`, last line exactly WORD, no earlier line equal to WORD) passes; so does the same shape with the first line `node .agent-factory/bin/run-state.mjs entry <decision|followup|doubt> <<'WORD'`.
# Another: a redirection ` > .agent-runs/verify_<change>_final<K>_<suite>.log` (optionally followed by ` 2>&1`) is not counted as a write.
# Another: a write of exactly one file tasks/<name>.md (quoted heredoc or ` > ` / ` >> ` redirection) is not counted as a write; the redirection form is not counted unless the command contains `cd ` or `pushd `.

INPUT=$(cat)
if [ -n "${1:-}" ]; then
  AGENT_TYPE=$(echo "$INPUT" | jq -r '.agent_type // empty')
  if [ -n "$AGENT_TYPE" ] && [ "$AGENT_TYPE" != "$1" ]; then
    exit 0
  fi
fi
CMD=$(echo "$INPUT" | jq -r '.tool_input.command // empty')
PATCH=$(echo "$INPUT" | jq -r '.tool_input.patch // empty')

is_progress_heredoc() {
  local first=${CMD%%$'\n'*} last=${CMD##*$'\n'} body word
  [ "$first" != "$CMD" ] || return 1
  local write='cat >>? (\.agent-runs|tasks)/[A-Za-z0-9_.-]+\.md'
  local entry='node \.agent-factory/bin/run-state\.mjs entry (decision|followup|doubt)'
  local single="^($write|$entry) <<'([A-Za-z_][A-Za-z0-9_]*)'\$"
  local double="^($write|$entry) <<\"([A-Za-z_][A-Za-z0-9_]*)\"\$"
  if [[ $first =~ $single ]] || [[ $first =~ $double ]]; then
    word=${BASH_REMATCH[4]}
  else
    return 1
  fi
  [[ $first == *..* ]] && return 1
  [ "$last" = "$word" ] || return 1
  body=${CMD#*$'\n'}
  [[ $body == *$'\n'* ]] || return 0
  body=$'\n'${body%$'\n'*}$'\n'
  [[ $body == *$'\n'"$word"$'\n'* ]] && return 1
  return 0
}

CODE_ROOTS=""
BINDING_AVAILABLE=0
ROOT_BINDING=0

load_code_roots() {
  local dir="${CLAUDE_PROJECT_DIR:-}" cwd
  if [ -z "$dir" ]; then
    cwd=$(echo "$INPUT" | jq -r '.cwd // empty')
    dir=$(git -C "${cwd:-.}" rev-parse --show-toplevel 2>/dev/null) || return 1
  fi
  [ -f "$dir/.agent-factory/binding.json" ] || return 1
  CODE_ROOTS=$(jq -r '.code_roots | if any(. == "." or . == "./") then "@root" else map(gsub("(?<c>[.^$*+?(){}|\\[\\]\\\\])"; "\\" + .c)) | join("|") end' "$dir/.agent-factory/binding.json" 2>/dev/null) || return 1
  if [ "$CODE_ROOTS" = "@root" ]; then
    CODE_ROOTS=""
    ROOT_BINDING=1
    return 1
  fi
  [ -n "$CODE_ROOTS" ] || return 1
  BINDING_AVAILABLE=1
}

load_code_roots || true

names_code_root() {
  [ "$BINDING_AVAILABLE" -eq 0 ] || echo "$1" | grep -E "($CODE_ROOTS)" > /dev/null
}

if [ -n "$CMD" ]; then
  if names_code_root "$CMD"; then
    SCAN=$(echo "$CMD" | sed -E 's# > \.agent-runs/verify_[A-Za-z0-9_-]+_final[0-9]+_[A-Za-z0-9_-]+\.log( 2>&1)?( |$)# #g')
    if ! echo "$CMD" | grep -E '(^|[^A-Za-z0-9_])(cd|pushd)\s' > /dev/null; then
      SCAN=$(echo "$SCAN" | sed -E 's# >>? tasks/[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*\.md( |$)# #g')
    fi
    if [ "$ROOT_BINDING" -eq 1 ]; then
      SCAN=$(echo "$SCAN" | sed -E 's# >>? \.agent-runs/[A-Za-z0-9_-][A-Za-z0-9_.-]*(/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*( |$)# #g')
    fi
    if ! is_progress_heredoc && echo "$SCAN" | grep -E '(\s>\s|\s>>\s|\|\s*tee|sed\s+-i|^(cp|mv)\s)' > /dev/null; then
      echo "Blocked: this agent must not write to source directories. Delegate to developer." >&2
      exit 2
    fi
  fi
fi

if [ -n "$PATCH" ]; then
  PATCH_TARGET_ROOTS=""
  [ "$BINDING_AVAILABLE" -eq 0 ] || PATCH_TARGET_ROOTS="($CODE_ROOTS)"
  if [ "$ROOT_BINDING" -eq 1 ]; then
    PATCH=$(echo "$PATCH" | grep -Ev '^\*\*\*[[:space:]]+(Add File:|Update File:|Delete File:|Move to:)[[:space:]]*\.agent-runs/[A-Za-z0-9_-][A-Za-z0-9_.-]*(/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*[[:space:]]*$')
  fi
  if echo "$PATCH" | grep -E "^\*\*\*[[:space:]]+(Add File:|Update File:|Delete File:|Move to:)[[:space:]]*${PATCH_TARGET_ROOTS}" > /dev/null; then
    echo "Blocked: this agent must not write to source directories. Delegate to developer." >&2
    exit 2
  fi
fi

exit 0
