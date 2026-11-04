#!/usr/bin/env bash

if [ -n "${CLAUDE_PROJECT_DIR:-}" ] && [ ! -f "$CLAUDE_PROJECT_DIR/openspec/progress/approvals.md" ]; then
	exit 0
fi

command -v node >/dev/null 2>&1 || exit 0

dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

node "$dir/lib/approval-log.mjs" done >/dev/null 2>&1

exit 0
