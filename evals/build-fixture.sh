#!/bin/sh
set -eu

package=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
cp -R "$package/evals/fixture/." "$work"
cd "$work"
node "$package/bin/agent-factory.ts" update --from "$package"
node "$package/bin/agent-factory.ts" build
node "$package/bin/agent-factory.ts" check
