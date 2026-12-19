#!/usr/bin/env bash

INPUT=$(cat)

ROOT=$(git rev-parse --show-toplevel 2>/dev/null || true)

resolve_core_hook_dir() {
  if [ -n "$ROOT" ] && [ -d "$ROOT/.agent-factory/core/hooks" ]; then
    printf '%s' "$ROOT/.agent-factory/core/hooks"
  else
    ( cd "$(dirname "${BASH_SOURCE[0]}")" && pwd )
  fi
}

HOOK_DIR=$(resolve_core_hook_dir)
PROJECT_HOOK_DIR="${ROOT:-.}/harness/hooks"

agent_type=$(printf '%s' "$INPUT" | jq -r '.agent_type // .agentType // empty')
[ -z "$agent_type" ] && agent_type=leader

run_from() {
  local dir="$1"
  shift
  local script="$1"
  shift
  local output
  output=$(printf '%s' "$INPUT" | bash "$dir/$script" "$@")
  local status=$?
  if [ "$status" -ne 0 ]; then
    exit "$status"
  fi
  if [ -n "$output" ]; then
    printf '%s' "$output"
    exit 0
  fi
}

run_hook() {
  run_from "$HOOK_DIR" "$@"
}

run_project_hook() {
  run_from "$PROJECT_HOOK_DIR" "$@"
}

HARNESS_PROVIDER=codex run_hook danger-guard.sh
# project-global-hooks

case "$agent_type" in
  implementer)
    run_hook require-run-record.sh
    run_hook block-unscoped-runs.sh implementer
    run_hook block-test-writes.sh
    run_hook block-convention-writes.sh
    ;;
  test-writer)
    run_hook require-run-record.sh
    run_hook block-unscoped-runs.sh test-writer
    run_hook block-convention-writes.sh
    ;;
  reviewer | proposal-reviewer | reviewer-security | design-reviewer | finding-verifier | explore | revert-planner | deliverer)
    run_hook block-source-writes.sh
    run_hook block-non-progress-writes.sh
    run_hook block-verification.sh
    ;;
  verify-runner)
    run_hook block-source-writes.sh
    run_hook block-non-progress-writes.sh
    ;;
  *)
    run_hook block-source-writes.sh
    ;;
esac
# project-role-hooks

exit 0
