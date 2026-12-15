#!/bin/sh
set -eu

package=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
cp -R "$package/evals/fixture/." "$work"
cd "$work"
node "$package/bin/agent-factory.mjs" update --from "$package"
node "$package/bin/agent-factory.mjs" build
node "$package/bin/agent-factory.mjs" check
