#!/usr/bin/env bash

if ! command -v node >/dev/null 2>&1; then
  echo "Blocked: node is not available, so this hook cannot inspect the command. Install node." >&2
  exit 2
fi

dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

{ errors=$(node "$dir/lib/danger-guard.mjs" 2>&1 1>&3); status=$?; } 3>&1

case "$status" in
  0) exit 0 ;;
  2)
    printf '%s\n' "$errors" >&2
    exit 2
    ;;
  *)
    printf 'danger-guard could not inspect the command: node exited with status %s: %s\n' "$status" "$errors" >&2
    exit 2
    ;;
esac
