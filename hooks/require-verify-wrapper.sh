#!/usr/bin/env bash

if ! command -v node >/dev/null 2>&1; then
  echo "Blocked: node is not available, so this hook cannot inspect the command. Install node." >&2
  exit 2
fi

dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

node "$dir/lib/require-verify-wrapper.mjs"
status=$?

if [ "$status" -eq 0 ]; then
  exit 0
fi
exit 2
