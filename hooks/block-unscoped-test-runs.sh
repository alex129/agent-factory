#!/bin/bash
# harness/hooks/block-unscoped-test-runs.sh

source "$(dirname "${BASH_SOURCE[0]}")/lib/verification-patterns.sh" || exit 2
require_jq

INPUT=$(cat)
CMD=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // empty') || exit 2

if [ -z "$CMD" ]; then
  exit 0
fi

NORMALIZED=$(normalize_command "$CMD")

TEST_FILE_PATH='^[A-Za-z0-9_@/.+-]+$'

is_environment_test_file() {
  [[ "$3" =~ $TEST_FILE_PATH ]] && [[ "$3" != *..* ]] && is_declared_test_file "$1" "$2" "$3"
}

is_binding_file_run() {
  local environment kind template
  while read -r environment kind template; do
    [ -n "$template" ] || continue
    matches_template "$template" "is_environment_test_file $environment $kind" "$1" && return 0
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
  local env kind
  while read -r env kind; do
    [ "$env" = "$1" ] || continue
    is_environment_test_file "$env" "$kind" "$2" && return 0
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
  BURN_IN_FILE_GLOBS=$(declared_test_file_globs | sed -e '/^$/d' -e 's/^/  /')
  cat >&2 <<MSG
Blocked: the burn-in runner takes one env and exactly one file, as a single
command with no chaining, pipes, redirects or substitutions:
  node $BURN_IN_RUNNER <env> <file>
<env> is an environment of the binding that declares verification.burn_in, and
<file> is a package-relative file of its kind, matching a glob the environment
declares (environments[].tests.integration_files for an integration
environment, environments[].tests.e2e_files for an e2e one):
${BURN_IN_ENVIRONMENTS:-  (the project binding declares none or cannot be read)}
${BURN_IN_FILE_GLOBS:-  (the project binding declares no test file globs)}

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
      binding_templates environments.file_runs | cut -d' ' -f3-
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
