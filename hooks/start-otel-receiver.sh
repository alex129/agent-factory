#!/usr/bin/env bash

command -v node >/dev/null 2>&1 || exit 0

dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

root=$(node "$dir/lib/receiver-health.mjs" root 2>/dev/null)
if [ -z "$root" ]; then
	root=${CLAUDE_PROJECT_DIR:-}
fi
if [ -z "$root" ]; then
	root=$(git rev-parse --show-toplevel 2>/dev/null || pwd)
fi

receiver="$root/scripts/harness/otel-receiver.mjs"
[ -f "$receiver" ] || exit 0

node "$dir/lib/receiver-health.mjs" answers "$root" </dev/null >/dev/null 2>&1 && exit 0

receiver_args=("$receiver")
port=$(node "$dir/lib/receiver-health.mjs" port </dev/null 2>/dev/null)
if [ -n "$port" ]; then
	receiver_args+=(--port "$port")
fi

if command -v setsid >/dev/null 2>&1; then
	setsid node "${receiver_args[@]}" </dev/null >/dev/null 2>&1 &
else
	nohup node "${receiver_args[@]}" </dev/null >/dev/null 2>&1 &
fi

exit 0
