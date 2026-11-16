#!/usr/bin/env bash

INPUT=$(cat)
CMD=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // empty')

if printf '%s' "$CMD" | grep -Eq 'LC_ALL=C'; then
  echo "Blocked: run the command with the project locale." >&2
  exit 2
fi

exit 0
