#!/usr/bin/env bash

command -v node >/dev/null 2>&1 || exit 0

dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

{ errors=$(node "$dir/lib/danger-guard.mjs" 2>&1 1>&3); status=$?; } 3>&1

case "$status" in
  0)
    [ -z "$errors" ] || printf '%s\n' "$errors" >&2
    exit 0
    ;;
  2)
    printf '%s\n' "$errors" >&2
    exit 2
    ;;
  *) exit 0 ;;
esac
