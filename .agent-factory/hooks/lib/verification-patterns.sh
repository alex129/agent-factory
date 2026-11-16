#!/bin/bash
# harness/hooks/lib/verification-patterns.sh
# Shared matching logic for the verification hooks. Sourced, never executed.
# Used by block-verification.sh (reviewer, explore, curator, revert-planner),
# block-unscoped-verification.sh (implementer) and block-unscoped-test-runs.sh
# (test-writer). Sources the project-root and binding readers, so a hook that
# sources it fails closed when one of them is missing.

source "$(dirname "${BASH_SOURCE[0]}")/project-root.sh" || return 1
source "$(dirname "${BASH_SOURCE[0]}")/project-binding.sh" || return 1

# Fail closed: without jq the hook cannot read the command, so it denies.
require_jq() {
  if ! command -v jq >/dev/null 2>&1; then
    echo "Blocked: jq is not available, so this hook cannot inspect the command. Install jq." >&2
    exit 2
  fi
}

# Strip wrappers that would hide the real command from the pattern matchers:
# quote characters and backslashes (so p''npm or bash -c "pnpm exec vitest" are seen
# as plain words), a leading "cd ... && ", leading "FOO=bar " env assignments,
# and normalize the "--filter=<pkg>" and "-F <pkg>" spellings to "--filter <pkg>".
normalize_command() {
  printf '%s\n' "$1" \
    | tr -d "'\"\\\\" \
    | sed -E 's/^[[:space:]]*cd[[:space:]]+[^&]+[[:space:]]*&&[[:space:]]*//' \
    | sed -E 's/^([A-Z_][A-Z0-9_]*=[^[:space:]]+[[:space:]]+)+//' \
    | sed -E 's/--filter=([^[:space:]]+)/--filter \1/g' \
    | sed -E 's/(^|[[:space:]])-F[[:space:]]+([^[:space:]]+)/\1--filter \2/g'
}

# A single simple command: no chaining, background, pipes, newlines, command
# substitution or redirection. Anything else is never allow-listed.
is_single_simple_command() {
  case "$1" in
    *'&'* | *'|'* | *';'* | *'<'* | *'>'* | *'`'* | *'$('* | *$'\n'* | *$'\r'*) return 1 ;;
  esac
  return 0
}

SCOPED_UNIT_TEST_FILE='^[A-Za-z0-9_@/][]A-Za-z0-9_@/.+()[-]*\.(test|spec)\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$'
NON_UNIT_SEGMENT='(^|/)(integration|e2e)(/|$)'

is_scoped_unit_test_file() {
  [[ "$1" =~ $SCOPED_UNIT_TEST_FILE ]] && [[ "$1" != *..* ]] && ! [[ "$1" =~ $NON_UNIT_SEGMENT ]]
}

SAFE_WORD_CHARS='A-Za-z0-9@/._=+:-'
PLAIN_WORD="^[${SAFE_WORD_CHARS}]+\$"
PLAIN_WORDS="^[ ${SAFE_WORD_CHARS}]+\$"
SCOPED_COMMAND_CHARSET="^[]()['\" ${SAFE_WORD_CHARS}]+\$"

has_only_plain_words() {
  [[ "$1" =~ $PLAIN_WORDS ]]
}

is_quoted_word() {
  case "$1" in
    \'*\' | \"*\") return 0 ;;
  esac
  return 1
}

unit_test_file_word() {
  is_quoted_word "$1" || return 1
  local word="${1:1:${#1}-2}"
  is_scoped_unit_test_file "$word" || return 1
  printf '%s' "$word"
}

split_scoped_words() {
  SCOPED_WORDS=()
  [[ "$1" =~ $SCOPED_COMMAND_CHARSET ]] || return 1
  local -a raw
  local word file
  read -ra raw <<< "$1"
  for word in "${raw[@]}"; do
    if [[ "$word" =~ $PLAIN_WORD ]]; then
      SCOPED_WORDS+=("$word")
    else
      file=$(unit_test_file_word "$word") || return 1
      SCOPED_WORDS+=("$file")
    fi
  done
}

# The binding's command templates (environments[].scoped_checks, ci.format_files,
# ci.lint_files, the verification commands): the words before the first
# <placeholder> word are fixed; the placeholder words that follow (<file>,
# <test-file-path>, …) are filled with explicit file words, each accepted by
# the given predicate, one or more of them; a template with no placeholder
# matches only itself. Any other word after a placeholder, or a
# command that is not a single simple command, never matches.
PLACEHOLDER_WORD='^<[^>]+>(…)?$'

is_placeholder_word() {
  [[ "$1" =~ $PLACEHOLDER_WORD ]] || [ "$1" = "…" ]
}

matches_template() {
  local template="$1" predicate="$2" command="$3"
  split_scoped_words "$command" || return 1
  local -a words=("${SCOPED_WORDS[@]}") parts prefix=()
  read -ra parts <<< "$template"
  local index=0
  while [ "$index" -lt "${#parts[@]}" ] && ! is_placeholder_word "${parts[index]}"; do
    prefix+=("${parts[index]}")
    index=$((index + 1))
  done
  local -a placeholders=("${parts[@]:index}")
  [ "${#words[@]}" -ge "${#prefix[@]}" ] || return 1
  local position
  for position in "${!prefix[@]}"; do
    [ "${words[position]}" = "${prefix[position]}" ] || return 1
  done
  local -a files=("${words[@]:${#prefix[@]}}")
  if [ "${#placeholders[@]}" -eq 0 ]; then
    [ "${#files[@]}" -eq 0 ]
    return
  fi
  local placeholder
  for placeholder in "${placeholders[@]}"; do
    is_placeholder_word "$placeholder" || return 1
  done
  [ "${#files[@]}" -ge 1 ] || return 1
  local file
  for file in "${files[@]}"; do
    "$predicate" "$file" || return 1
  done
}

PLAIN_FILE_PATH='^[A-Za-z0-9_@./][A-Za-z0-9_@/.+-]*$'

is_plain_file_path() {
  [[ "$1" =~ $PLAIN_FILE_PATH ]] && [[ "$1" != *..* ]]
}

EXPLICIT_FILE_PATH='^/?([A-Za-z0-9_@.][A-Za-z0-9_@.+-]*/)*[A-Za-z0-9_@+-][A-Za-z0-9_@.+-]*\.[A-Za-z0-9]+$'

is_explicit_file_path() {
  [[ "$1" =~ $EXPLICIT_FILE_PATH ]] && [[ "$1" != *..* ]]
}

# One binding key's templates, one per line; nothing when the root or the
# binding cannot be read, so the command is not allowed (fail closed).
binding_templates() {
  local root
  root=$(project_root 2>/dev/null) || return 0
  binding_values "$root" "$1" 2>/dev/null
}

matches_binding_template() {
  local key="$1" predicate="$2" command="$3" template
  while IFS= read -r template; do
    [ -n "$template" ] || continue
    matches_template "$template" "$predicate" "$command" && return 0
  done < <(binding_templates "$key")
  return 1
}

# The binding's formatter in write mode (ci.format_files) FIXES files, it is
# not a pass/fail gate, so every role that may edit files may run it on
# explicit files.
is_binding_formatter_run() {
  matches_binding_template ci.format_files is_plain_file_path "$1"
}

is_binding_scoped_check() {
  matches_binding_template environments.scoped_checks is_scoped_unit_test_file "$1"
}

# A package-manager invocation followed by any global options (--filter X
# repeated, -r/--recursive, -C/--dir X, -w, ...) and an optional "run", so every
# spelling of "pnpm <options> [run] <script>" reaches the script name.
PACKAGE_SCRIPT_PREFIX='(pnpm|npm|yarn)([[:space:]]+(-[^[:space:]]*([[:space:]]+[^-[:space:]][^[:space:]]*)?|run|run-script))*[[:space:]]+'

# Script names that are verification: test (any suffix, as at HEAD), its
# aliases t/tst, the e2e suites (any suffix) and the root type check.
VERIFICATION_SCRIPT='(test[^[:space:]]*|tst([^A-Za-z0-9_:-]|$)|t([^A-Za-z0-9_:-]|$)|e2e[^[:space:]]*|ts-check)'

# Yarn's per-workspace spellings: "yarn workspace <name> [run] <script>" and
# "yarn workspaces foreach|run ... <script>".
YARN_WORKSPACE_PREFIX='yarn([[:space:]]+-[^[:space:]]*)*[[:space:]]+(workspace[[:space:]]+[^[:space:]|;&]+|workspaces[[:space:]]+(foreach|run)([[:space:]]+[^[:space:]|;&]+)*)[[:space:]]+(run[[:space:]]+)?'

# Verification commands blocked for every role. Each alternative is anchored at
# the start (^), after a separator (| ; & whitespace) or after a subshell or
# substitution opener (( `), so it cannot match inside an unrelated word.
VERIFICATION_BLOCK_PATTERN='(^|[|;&(`[:space:]])(tsc([[:space:]]|$)|'"$PACKAGE_SCRIPT_PREFIX$VERIFICATION_SCRIPT"'|'"$YARN_WORKSPACE_PREFIX$VERIFICATION_SCRIPT"'|npx[[:space:]]+(jest|vitest|tsc|eslint|biome|prettier|playwright)|(\./)?node_modules/\.bin/(vitest|tsc|jest|eslint|biome|prettier|playwright)|playwright[[:space:]]+test|bun[[:space:]]+test|jest([[:space:]]|$)|vitest([[:space:]]|$)|biome[[:space:]]+(check|ci|lint)|eslint([[:space:]]|$)|prettier[[:space:]]+--(check|write)|pytest([[:space:]]|$)|cargo[[:space:]]+test|go[[:space:]]+test|mypy([[:space:]]|$)|ruff[[:space:]]+check)'

is_blocked_verification() {
  printf '%s\n' "$1" | grep -Eq "$VERIFICATION_BLOCK_PATTERN"
}
