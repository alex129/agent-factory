#!/bin/bash
# harness/hooks/block-unscoped-test-runs.sh
# Test-writer-only. Allows, as single simple commands, only the commands the
# project binding declares, each placeholder filled with explicit files:
#   each environments[].scoped_checks template (unit test files),
#   ci.format_files and ci.lint_files (any explicit files),
#   each environments[].verification.integration, .e2e and .burn_in template
#   (integration files for an environment that declares an integration
#   command, e2e flows for the others),
#   node [./].agent-factory/scripts/burn-in.mjs <env> <one file>, where <env>
#   declares verification.burn_in and the file is of its kind
# (any other command holding both a node word and a burn-in.mjs word is
# blocked). Whole-suite, directory, glob, shard and other package-script runs
# stay blocked; so does everything block-verification.sh blocks. Fails closed:
# a missing helper library, a missing jq or an unreadable binding allows none
# of the declared commands.

source "$(dirname "${BASH_SOURCE[0]}")/lib/verification-patterns.sh" || exit 2
require_jq

INPUT=$(cat)
CMD=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // empty') || exit 2

if [ -z "$CMD" ]; then
  exit 0
fi

NORMALIZED=$(normalize_command "$CMD")

E2E_TEST_FILE='^e2e/[A-Za-z0-9_@/.+-]+\.integration\.test\.ts$'
INTEGRATION_TEST_FILE='^tests/integration/[A-Za-z0-9_@/.+-]+\.integration\.test\.ts$'
INTEGRATION_KIND='integration'
E2E_KIND='e2e'

is_e2e_test_file() {
  [[ "$1" =~ $E2E_TEST_FILE ]] && [[ "$1" != *..* ]]
}

is_integration_test_file() {
  [[ "$1" =~ $INTEGRATION_TEST_FILE ]] && [[ "$1" != *..* ]]
}

test_file_predicate_of() {
  case "$1" in
    "$INTEGRATION_KIND") printf '%s' is_integration_test_file ;;
    "$E2E_KIND") printf '%s' is_e2e_test_file ;;
    *) return 1 ;;
  esac
}

is_binding_file_run() {
  local kind template predicate
  while read -r kind template; do
    [ -n "$template" ] || continue
    predicate=$(test_file_predicate_of "$kind") || continue
    matches_template "$template" "$predicate" "$1" && return 0
  done < <(binding_templates environments.file_runs)
  return 1
}

is_binding_lint_run() {
  matches_binding_template ci.lint_files is_explicit_file_path "$1"
}

BURN_IN_RUNNER='.agent-factory/scripts/burn-in.mjs'
NODE_WORD='(^|[[:space:]|;&(`=])([^[:space:]|;&()`=]*/)?node([[:space:]|;&)`]|$)'
BURN_IN_WORD='(^|[[:space:]|;&(`=/])burn-in\.mjs([[:space:]|;&)`]|$)'

is_burn_in_invocation() {
  printf '%s\n' "$1" | grep -Eq "$NODE_WORD" && printf '%s\n' "$1" | grep -Eq "$BURN_IN_WORD"
}

is_burn_in_test_file_for() {
  local env kind predicate
  while read -r env kind; do
    [ "$env" = "$1" ] || continue
    predicate=$(test_file_predicate_of "$kind") || continue
    "$predicate" "$2" && return 0
  done < <(binding_templates environments.burn_in_kinds)
  return 1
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
  BURN_IN_ENVIRONMENTS=$(binding_templates environments.burn_in_kinds | sed 's/^/  /')
  cat >&2 <<MSG
Blocked: the burn-in runner takes one env and exactly one file, as a single
command with no chaining, pipes, redirects or substitutions:
  node $BURN_IN_RUNNER <env> <file>
<env> is an environment of the binding that declares verification.burn_in, and
<file> is a package-relative file of its kind (tests/integration/…/<name>.integration.test.ts
for an integration environment, e2e/…/<flow>.integration.test.ts for an e2e one):
${BURN_IN_ENVIRONMENTS:-  (the project binding declares none or cannot be read)}

Command rejected: $CMD

Run each file you wrote through its own runner command; the leader runs
several files at once.
MSG
  exit 2
fi

if is_binding_formatter_run "$CMD" || is_binding_lint_run "$CMD" || is_binding_scoped_check "$CMD" || is_binding_file_run "$CMD"; then
  exit 0
fi

if is_blocked_verification "$NORMALIZED"; then
  DECLARED_RUNS=$(
    {
      binding_templates environments.scoped_checks
      binding_templates environments.file_runs | cut -d' ' -f2-
      binding_templates ci.format_files
      binding_templates ci.lint_files
    } | sed -e '/^none (/d' -e 's/^/  /'
  )
  cat >&2 <<MSG
Blocked: this is not a scoped test run. The test-writer may run only, as a
single command with no chaining, pipes, redirects or substitutions, a command
the project binding declares (environments[].scoped_checks, the
environments[].verification integration, e2e and burn_in commands,
ci.format_files, ci.lint_files), each placeholder filled with explicit files:
${DECLARED_RUNS:-  (the project binding declares none or cannot be read)}

Command rejected: $CMD

Run the files you wrote, one explicit path at a time, with retries off; the
leader runs the block-level gate. Whole suites, directories, globs, shards,
package test scripts and the root type check belong to the leader.
MSG
  exit 2
fi

exit 0
