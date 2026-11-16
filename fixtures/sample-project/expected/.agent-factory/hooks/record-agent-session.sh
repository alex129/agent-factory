#!/usr/bin/env bash

log='openspec/progress/tokens.md'
if [ -n "${CLAUDE_PROJECT_DIR:-}" ] && [ ! -f "$CLAUDE_PROJECT_DIR/$log" ]; then
	top=$(git rev-parse --show-toplevel 2>/dev/null)
	if [ -z "$top" ] || [ ! -f "$top/$log" ]; then
		exit 0
	fi
fi

command -v node >/dev/null 2>&1 || exit 0

dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

node "$dir/lib/usage-log.mjs" record >/dev/null 2>&1

exit 0
