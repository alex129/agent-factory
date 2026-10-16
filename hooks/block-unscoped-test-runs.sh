#!/bin/bash
# harness/hooks/block-unscoped-test-runs.sh
# Test-writer-only. Allows the implementer's two scoped shapes plus scoped
# integration/e2e runs of explicit test files and a Biome check of explicit
# files, each as a single simple command:
#   pnpm --filter <pkg> exec vitest run [--project=<unit*>] <unit-test-file>…
#   pnpm --filter <pkg> ts-check
#   pnpm --filter <pkg> exec playwright test [--retries=0] <e2e/…/*.integration.test.ts>…
#   pnpm --filter <pkg> exec vitest run --config vitest.config.integration.mts [--retry=0] <tests/integration/…/*.integration.test.ts>…
#   pnpm test:backend:integration:debug <tests/integration/…/*.integration.test.ts>…
#   pnpm biome check [--write] <file>…
# (--filter=<pkg> and -F <pkg> are accepted spellings; the unit selector is
# --project=<name> or --project <name> with a unit* name). Whole-suite,
# directory, glob, shard and other package-script runs stay blocked; so does
# everything block-verification.sh blocks. Fails closed: a missing helper
# library or a missing jq denies the command.

source "$(dirname "${BASH_SOURCE[0]}")/lib/verification-patterns.sh" || exit 2
require_jq

INPUT=$(cat)
CMD=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // empty') || exit 2

if [ -z "$CMD" ]; then
  exit 0
fi

NORMALIZED=$(normalize_command "$CMD")

if is_biome_write "$CMD"; then
  exit 0
fi

SCOPED_PACKAGE='^@?[A-Za-z0-9][A-Za-z0-9._-]*(/[A-Za-z0-9][A-Za-z0-9._-]*)?$'
UNIT_TEST_FILE='^[A-Za-z0-9_@/][A-Za-z0-9_@/.+-]*\.(test|spec)\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$'
NON_UNIT_SEGMENT='(^|/)(integration|e2e)(/|$)'
E2E_TEST_FILE='^e2e/[A-Za-z0-9_@/.+-]+\.integration\.test\.ts$'
INTEGRATION_TEST_FILE='^tests/integration/[A-Za-z0-9_@/.+-]+\.integration\.test\.ts$'
INTEGRATION_CONFIG='vitest.config.integration.mts'
INTEGRATION_DEBUG_SCRIPT='test:backend:integration:debug'
BIOME_TARGET_FILE='^[A-Za-z0-9_@/][A-Za-z0-9_@/.+-]*\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|json|jsonc)$'

is_scoped_package() {
  [[ "$1" =~ $SCOPED_PACKAGE ]] && [[ "$1" != *..* ]]
}

is_unit_test_file() {
  [[ "$1" =~ $UNIT_TEST_FILE ]] && [[ "$1" != *..* ]] && ! [[ "$1" =~ $NON_UNIT_SEGMENT ]]
}

is_e2e_test_file() {
  [[ "$1" =~ $E2E_TEST_FILE ]] && [[ "$1" != *..* ]]
}

is_integration_test_file() {
  [[ "$1" =~ $INTEGRATION_TEST_FILE ]] && [[ "$1" != *..* ]]
}

is_biome_target_file() {
  [[ "$1" =~ $BIOME_TARGET_FILE ]] && [[ "$1" != *..* ]]
}

all_match() {
  local predicate="$1"
  shift
  [ "$#" -ge 1 ] || return 1
  local file
  for file in "$@"; do
    "$predicate" "$file" || return 1
  done
}

has_only_plain_words() {
  [[ "$1" =~ ^[A-Za-z0-9\ @/._=+-]+$ ]]
}

is_scoped_check() {
  has_only_plain_words "$1" || return 1
  local -a words
  read -ra words <<< "$1"
  [ "${words[0]}" = "pnpm" ] || return 1

  local package next
  case "${words[1]}" in
    --filter | -F)
      package="${words[2]}"
      next=3
      ;;
    --filter=*)
      package="${words[1]#--filter=}"
      next=2
      ;;
    *) return 1 ;;
  esac
  is_scoped_package "$package" || return 1

  local -a rest=("${words[@]:next}")
  if [ "${#rest[@]}" -eq 1 ] && [ "${rest[0]}" = "ts-check" ]; then
    return 0
  fi
  [ "${rest[0]}" = "exec" ] || return 1

  if [ "${rest[1]}" = "playwright" ] && [ "${rest[2]}" = "test" ]; then
    local -a e2e_files=("${rest[@]:3}")
    if [ "${e2e_files[0]}" = "--retries=0" ]; then
      e2e_files=("${e2e_files[@]:1}")
    fi
    all_match is_e2e_test_file "${e2e_files[@]}"
    return
  fi

  [ "${rest[1]}" = "vitest" ] && [ "${rest[2]}" = "run" ] || return 1
  local -a files=("${rest[@]:3}")
  if [ "${files[0]}" = "--config" ] && [ "${files[1]}" = "$INTEGRATION_CONFIG" ]; then
    files=("${files[@]:2}")
    if [ "${files[0]}" = "--retry=0" ]; then
      files=("${files[@]:1}")
    fi
    all_match is_integration_test_file "${files[@]}"
    return
  fi
  files=("${files[@]:$(unit_project_selector_width "${files[0]}" "${files[1]}")}")
  all_match is_unit_test_file "${files[@]}"
}

is_scoped_integration_script() {
  local prefix="pnpm $INTEGRATION_DEBUG_SCRIPT "
  [[ "$1" == "$prefix"* ]] || return 1
  local paths="${1#"$prefix"}"
  has_only_plain_words "$paths" || return 1
  local -a files
  read -ra files <<< "$paths"
  all_match is_integration_test_file "${files[@]}"
}

is_scoped_biome_check() {
  has_only_plain_words "$1" || return 1
  local -a words
  read -ra words <<< "$1"
  [ "${words[0]}" = "pnpm" ] && [ "${words[1]}" = "biome" ] && [ "${words[2]}" = "check" ] || return 1
  local -a files=("${words[@]:3}")
  if [ "${files[0]}" = "--write" ]; then
    files=("${files[@]:1}")
  fi
  all_match is_biome_target_file "${files[@]}"
}

if is_scoped_check "$CMD" || is_scoped_integration_script "$CMD" || is_scoped_biome_check "$CMD"; then
  exit 0
fi

if is_blocked_verification "$NORMALIZED"; then
  cat >&2 <<MSG
Blocked: this is not a scoped test run. The test-writer may run only, as a
single command with no chaining, pipes, redirects or substitutions:
  pnpm --filter <pkg> exec vitest run [--project=<unit project>] <file>.test.ts …
  pnpm --filter <pkg> ts-check
  pnpm --filter <pkg> exec playwright test [--retries=0] e2e/…/<flow>.integration.test.ts …
  pnpm --filter <pkg> exec vitest run --config vitest.config.integration.mts [--retry=0] tests/integration/…/<name>.integration.test.ts …
  pnpm test:backend:integration:debug tests/integration/…/<name>.integration.test.ts …
  pnpm biome check [--write] <file> …
(<unit project> is unit on web, unit-fast or unit-isolated on backend.)

Command rejected: $CMD

Run the files you wrote, one explicit path at a time, with retries off; the
leader runs the block-level gate. Whole suites, directories, globs, shards,
package test/test:*/e2e scripts and the root type check belong to the leader.
MSG
  exit 2
fi

exit 0
