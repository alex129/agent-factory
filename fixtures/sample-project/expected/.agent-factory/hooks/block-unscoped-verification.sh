#!/bin/bash
# harness/hooks/block-unscoped-verification.sh
# Implementer-only (Design 1). The implementer may run scoped checks as feedback
# but never the block-level gate. Allows exactly two single simple commands:
#   pnpm --filter <pkg> exec vitest run [--project=<unit*>] <test-file>…  (>=1 file)
#   pnpm --filter <pkg> ts-check
# (--filter=<pkg> and -F <pkg> are accepted spellings; so is --project <unit*>,
# where <unit*> is unit, unit-fast, unit-isolated, ...). <pkg> is one package
# name, never a selector; every <test-file> is an explicit unit test file path.
# Everything block-verification.sh blocks stays blocked, plus the root ts-check,
# the package test/test:* scripts in any spelling, integration and e2e.
# Fails closed: a missing helper library or a missing jq denies the command.

source "$(dirname "${BASH_SOURCE[0]}")/lib/verification-patterns.sh" || exit 2
require_jq

INPUT=$(cat)
CMD=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // empty') || exit 2

if [ -z "$CMD" ]; then
  exit 0
fi

NORMALIZED=$(normalize_command "$CMD")

# The Biome auto-formatter in WRITE mode FIXES formatting; it is not a gate.
if is_biome_write "$CMD"; then
  exit 0
fi

SCOPED_PACKAGE='^@?[A-Za-z0-9][A-Za-z0-9._-]*(/[A-Za-z0-9][A-Za-z0-9._-]*)?$'

is_scoped_package() {
  [[ "$1" =~ $SCOPED_PACKAGE ]] && [[ "$1" != *..* ]]
}

are_scoped_test_files() {
  [ "$#" -ge 1 ] || return 1
  local file
  for file in "$@"; do
    is_scoped_unit_test_file "$file" || return 1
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

  [ "${rest[0]}" = "exec" ] && [ "${rest[1]}" = "vitest" ] && [ "${rest[2]}" = "run" ] || return 1
  local -a files=("${rest[@]:3}")
  files=("${files[@]:$(unit_project_selector_width "${files[0]}" "${files[1]}")}")
  are_scoped_test_files "${files[@]}"
}

if is_scoped_check "$CMD"; then
  exit 0
fi

if is_blocked_verification "$NORMALIZED"; then
  cat >&2 <<EOF
Blocked: this is not a scoped check. The implementer may run only, as a single
command with no chaining, pipes, redirects or substitutions:
  pnpm --filter <pkg> exec vitest run [--project=<unit project>] <file>.test.ts …
  pnpm --filter <pkg> ts-check
(<unit project> is one of the environment's unit projects, tests.unit_projects of the binding.)

Command rejected: $CMD

Scoped checks are feedback, not the gate. The leader runs the full block-level
verification once for the whole block. Unscoped runs, directory or glob paths,
extra vitest flags, package selectors, the root type check, the package
test/test:* scripts, integration and e2e suites all belong to the leader.
EOF
  exit 2
fi

exit 0
