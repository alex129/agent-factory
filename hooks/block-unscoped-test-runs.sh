#!/bin/bash
# harness/hooks/block-unscoped-test-runs.sh
# Test-writer-only. Allows the implementer's two scoped shapes plus scoped
# integration/e2e runs of explicit test files and a Biome check of explicit
# files, each as a single simple command:
#   pnpm --filter <pkg> exec vitest run [--project=<unit*>] <unit-test-file>…
#   pnpm --filter <pkg> ts-check
#   pnpm --filter <pkg> exec playwright test [--retries=0] <e2e/…/*.integration.test.ts>…
#   pnpm --filter <pkg> exec vitest run --config vitest.config.integration.mts [--retry=0] <tests/integration/…/*.integration.test.ts>…
#   <an environments[].verification.integration command of the binding, its
#    trailing <file>… placeholder filled with> <tests/integration/…/*.integration.test.ts>…
#   biome check [--write] <file>… through pnpm
#   node [./].agent-factory/scripts/burn-in.mjs <env> <one integration/e2e file>
# (--filter=<pkg> and -F <pkg> are accepted spellings; the unit selector is
# --project=<name> or --project <name> with a unit* name; any other command
# holding both a node word and a burn-in.mjs word is blocked). Whole-suite,
# directory, glob, shard and other package-script runs stay blocked; so does
# everything block-verification.sh blocks. Fails closed: a missing helper
# library or a missing jq denies the command.

source "$(dirname "${BASH_SOURCE[0]}")/lib/verification-patterns.sh" || exit 2
source "$(dirname "${BASH_SOURCE[0]}")/lib/project-root.sh" || exit 2
source "$(dirname "${BASH_SOURCE[0]}")/lib/project-binding.sh" || exit 2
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
E2E_TEST_FILE='^e2e/[A-Za-z0-9_@/.+-]+\.integration\.test\.ts$'
INTEGRATION_TEST_FILE='^tests/integration/[A-Za-z0-9_@/.+-]+\.integration\.test\.ts$'
INTEGRATION_CONFIG='vitest.config.integration.mts'
FILE_PLACEHOLDER='^<[^>]+>'
BIOME_TARGET_FILE='^[A-Za-z0-9_@/][A-Za-z0-9_@/.+-]*\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|json|jsonc)$'

is_scoped_package() {
  [[ "$1" =~ $SCOPED_PACKAGE ]] && [[ "$1" != *..* ]]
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

is_scoped_check() {
  split_scoped_words "$1" || return 1
  local -a words=("${SCOPED_WORDS[@]}")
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
  all_match is_scoped_unit_test_file "${files[@]}"
}

declared_integration_prefixes() {
  local root commands command
  root=$(project_root 2>/dev/null) || return 0
  commands=$(binding_values "$root" environments.verification.integration 2>/dev/null)
  while IFS= read -r command; do
    [[ "${command##* }" =~ $FILE_PLACEHOLDER ]] || continue
    [ "${command% *}" != "$command" ] || continue
    printf '%s\n' "${command% *}"
  done <<< "$commands"
}

is_scoped_integration_run() {
  local prefix="$1 "
  [[ "$2" == "$prefix"* ]] || return 1
  local paths="${2#"$prefix"}"
  has_only_plain_words "$paths" || return 1
  local -a files
  read -ra files <<< "$paths"
  all_match is_integration_test_file "${files[@]}"
}

is_scoped_integration_script() {
  local prefix
  while IFS= read -r prefix; do
    [ -n "$prefix" ] || continue
    is_scoped_integration_run "$prefix" "$1" && return 0
  done < <(declared_integration_prefixes)
  return 1
}

integration_usage_lines() {
  local prefix
  while IFS= read -r prefix; do
    [ -n "$prefix" ] || continue
    printf '  %s tests/integration/…/<name>.integration.test.ts …\n' "$prefix"
  done < <(declared_integration_prefixes)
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

BURN_IN_RUNNER='.agent-factory/scripts/burn-in.mjs'
NODE_WORD='(^|[[:space:]|;&(`=])([^[:space:]|;&()`=]*/)?node([[:space:]|;&)`]|$)'
BURN_IN_WORD='(^|[[:space:]|;&(`=/])burn-in\.mjs([[:space:]|;&)`]|$)'

is_burn_in_invocation() {
  printf '%s\n' "$1" | grep -Eq "$NODE_WORD" && printf '%s\n' "$1" | grep -Eq "$BURN_IN_WORD"
}

is_burn_in_test_file_for() {
  case "$1" in
    backend) is_integration_test_file "$2" ;;
    web | mobile) is_e2e_test_file "$2" ;;
    *) return 1 ;;
  esac
}

is_scoped_burn_in() {
  is_single_simple_command "$1" || return 1
  has_only_plain_words "$1" || return 1
  local -a words
  read -ra words <<< "$1"
  [ "${#words[@]}" -eq 4 ] || return 1
  [ "${words[0]}" = "node" ] || return 1
  [ "${words[1]}" = "$BURN_IN_RUNNER" ] || [ "${words[1]}" = "./$BURN_IN_RUNNER" ] || return 1
  is_burn_in_test_file_for "${words[2]}" "${words[3]}"
}

if is_burn_in_invocation "$NORMALIZED"; then
  if is_scoped_burn_in "$CMD"; then
    exit 0
  fi
  cat >&2 <<MSG
Blocked: the burn-in runner takes one env and exactly one file, as a single
command with no chaining, pipes, redirects or substitutions:
  node $BURN_IN_RUNNER <env> <file>
(<file> is package-relative: tests/integration/…/<name>.integration.test.ts for
an integration file, e2e/…/<flow>.integration.test.ts for an e2e flow.)

Command rejected: $CMD

Run each file you wrote through its own runner command; the leader runs
several files at once.
MSG
  exit 2
fi

if is_scoped_check "$CMD" || is_scoped_integration_script "$CMD" || is_scoped_biome_check "$CMD"; then
  exit 0
fi

if is_blocked_verification "$NORMALIZED"; then
  INTEGRATION_USAGE=$(integration_usage_lines)
  cat >&2 <<MSG
Blocked: this is not a scoped test run. The test-writer may run only, as a
single command with no chaining, pipes, redirects or substitutions:
  pnpm --filter <pkg> exec vitest run [--project=<unit project>] <file>.test.ts …
  pnpm --filter <pkg> ts-check
  pnpm --filter <pkg> exec playwright test [--retries=0] e2e/…/<flow>.integration.test.ts …
  pnpm --filter <pkg> exec vitest run --config vitest.config.integration.mts [--retry=0] tests/integration/…/<name>.integration.test.ts …
${INTEGRATION_USAGE:+$INTEGRATION_USAGE
}  biome check [--write] <file> … through pnpm
(<unit project> is one of the environment's unit projects, tests.unit_projects of the binding.)

Command rejected: $CMD

Run the files you wrote, one explicit path at a time, with retries off; the
leader runs the block-level gate. Whole suites, directories, globs, shards,
package test/test:*/e2e scripts and the root type check belong to the leader.
MSG
  exit 2
fi

exit 0
