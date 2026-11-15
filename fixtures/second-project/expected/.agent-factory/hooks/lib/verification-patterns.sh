#!/bin/bash
# harness/hooks/lib/verification-patterns.sh
# Shared matching logic for the verification hooks. Sourced, never executed.
# Used by block-verification.sh (reviewer, explore, curator, revert-planner),
# block-unscoped-verification.sh (implementer) and block-unscoped-test-runs.sh
# (test-writer).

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

# The Biome auto-formatter in WRITE mode FIXES files, it is not a pass/fail gate,
# so every role that may edit files may run it, as a single simple command that
# carries a standalone --write token and whose command word is exactly biome,
# node_modules/.bin/biome or ./node_modules/.bin/biome, or exactly biome after
# pnpm, npx or pnpm exec ("npx exec" runs the package exec, not Biome).
# Another executable that only happens to be named biome, a read-only biome,
# or a chained biome write stays blocked.
is_biome_write() {
  is_single_simple_command "$1" || return 1
  local -a words
  read -ra words <<< "$1"
  while [ "${#words[@]}" -gt 0 ] && [[ "${words[0]}" =~ ^[A-Za-z_][A-Za-z0-9_]*= ]]; do
    words=("${words[@]:1}")
  done
  case "${words[0]}" in
    pnpm)
      words=("${words[@]:1}")
      [ "${words[0]}" = "exec" ] && words=("${words[@]:1}")
      [ "${words[0]}" = "biome" ] || return 1
      ;;
    npx)
      words=("${words[@]:1}")
      [ "${words[0]}" = "biome" ] || return 1
      ;;
    biome | node_modules/.bin/biome | ./node_modules/.bin/biome) ;;
    *) return 1 ;;
  esac
  local word
  for word in "${words[@]:1}"; do
    [ "$word" = "--write" ] && return 0
  done
  return 1
}

# A vitest unit-project selector placed right after "vitest run": the
# --project=<name> or --project <name> spelling, where <name> is a unit
# project of the binding's tests.unit_projects ("unit", "unit-fast", ...). Prints how many
# leading words form the selector (0, 1 or 2) so the caller can skip them.
# Any other project (storybook, ...) is not a selector and stays blocked.
UNIT_PROJECT_NAME='^unit(-[A-Za-z0-9]+)*$'

unit_project_selector_width() {
  if [[ "$1" == --project=* ]] && [[ "${1#--project=}" =~ $UNIT_PROJECT_NAME ]]; then
    echo 1
  elif [ "$1" = "--project" ] && [[ "$2" =~ $UNIT_PROJECT_NAME ]]; then
    echo 2
  else
    echo 0
  fi
}

SCOPED_UNIT_TEST_FILE='^[A-Za-z0-9_@/][]A-Za-z0-9_@/.+()[-]*\.(test|spec)\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$'
NON_UNIT_SEGMENT='(^|/)(integration|e2e)(/|$)'

is_scoped_unit_test_file() {
  [[ "$1" =~ $SCOPED_UNIT_TEST_FILE ]] && [[ "$1" != *..* ]] && ! [[ "$1" =~ $NON_UNIT_SEGMENT ]]
}

SAFE_WORD_CHARS='A-Za-z0-9@/._=+-'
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
