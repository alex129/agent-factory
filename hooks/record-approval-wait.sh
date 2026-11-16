#!/usr/bin/env bash

log='openspec/progress/approvals.md'
if [ -n "${CLAUDE_PROJECT_DIR:-}" ] && [ ! -f "$CLAUDE_PROJECT_DIR/$log" ]; then
	source "${BASH_SOURCE[0]%/*}/lib/project-root.sh" || exit 0
	[ -f "$(project_root 2>/dev/null)/$log" ] || exit 0
fi

command -v node >/dev/null 2>&1 || exit 0

dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

node "$dir/lib/approval-log.mjs" done >/dev/null 2>&1

exit 0
