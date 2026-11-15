#!/usr/bin/env bash

INPUT=$(cat)

resolve_hook_dir() {
  local root
  root=$(git rev-parse --show-toplevel 2>/dev/null || true)
  if [ -n "$root" ] && [ -d "$root/.agent-factory/hooks" ]; then
    printf '%s' "$root/.agent-factory/hooks"
  else
    ( cd "$(dirname "${BASH_SOURCE[0]}")" && pwd )
  fi
}

HOOK_DIR=$(resolve_hook_dir)

agent_type=$(printf '%s' "$INPUT" | jq -r '.agent_type // .agentType // empty')
[ -z "$agent_type" ] && agent_type=leader

run_hook() {
  local script="$1"
  local output
  output=$(printf '%s' "$INPUT" | bash "$HOOK_DIR/$script")
  local status=$?
  if [ "$status" -ne 0 ]; then
    exit "$status"
  fi
  if [ -n "$output" ]; then
    printf '%s' "$output"
    exit 0
  fi
}

HARNESS_PROVIDER=codex run_hook danger-guard.sh

case "$agent_type" in
  implementer)
    run_hook block-unscoped-verification.sh
    run_hook check-locale.sh
    ;;
  test-writer)
    run_hook block-unscoped-test-runs.sh
    ;;
  curator)
    run_hook block-non-docs-writes.sh
    run_hook block-verification.sh
    ;;
  revert-planner)
    run_hook block-non-progress-writes.sh
    run_hook block-verification.sh
    ;;
  reviewer)
    run_hook block-source-writes.sh
    run_hook block-verification.sh
    ;;
  reviewer-correctness)
    run_hook block-source-writes.sh
    run_hook block-verification.sh
    ;;
  reviewer-conventions)
    run_hook block-source-writes.sh
    run_hook block-verification.sh
    ;;
  reviewer-security)
    run_hook block-source-writes.sh
    run_hook block-verification.sh
    ;;
  reviewer-tests)
    run_hook block-source-writes.sh
    run_hook block-verification.sh
    ;;
  finding-verifier)
    run_hook block-source-writes.sh
    run_hook block-verification.sh
    ;;
  explore)
    run_hook block-source-writes.sh
    run_hook block-verification.sh
    ;;
  *)
    run_hook block-leader-writes.sh
    run_hook block-source-writes.sh
    run_hook allow-progress-cleanup.sh
    ;;
esac

exit 0
