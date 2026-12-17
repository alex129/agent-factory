#!/usr/bin/env bash
set -u

input=$(cat)
cd "${CLAUDE_PROJECT_DIR:-$PWD}" || exit 0

metrics=.agent-runs/metrics_none.md

fail() {
  echo "eval-stop: $1" >&2
  exit 0
}

base=$(git log --grep '^eval base ' --format=%H -1) || fail "cannot find the eval base commit"
[ -n "$base" ] || fail "cannot find the eval base commit"

transcript=$(printf '%s' "$input" | node -e '
let data = "";
process.stdin.on("data", (chunk) => { data += chunk; });
process.stdin.on("end", () => {
  try { process.stdout.write(JSON.parse(data).transcript_path ?? ""); } catch {}
});
')
stop_active=$(printf '%s' "$input" | node -e '
let data = "";
process.stdin.on("data", (chunk) => { data += chunk; });
process.stdin.on("end", () => {
  try { process.stdout.write(String(JSON.parse(data).stop_hook_active === true)); } catch { process.stdout.write("false"); }
});
')
if [ "$stop_active" != "true" ] && [ -f "$metrics" ] && ! grep -q '^end ' "$metrics" && [ -n "$transcript" ] && [ -f "$transcript" ] && grep -q 'metrics_none\.md' "$transcript"; then
  exit 0
fi

if [ -f "$metrics" ]; then
  if section=$(node .agent-factory/bin/run-metrics.mjs section "$HOME/.cache/harness-evals/otel-events.jsonl" "$metrics" --base "$base"); then
    printf '%s\n' "$section" > .agent-runs/metrics.md
  else
    echo "eval-stop: run-metrics section failed" >&2
  fi
fi

if [ -n "$transcript" ] && [ -f "$transcript" ]; then
  node -e '
const lines = require("node:fs").readFileSync(process.argv[1], "utf8").split("\n");
let text = "";
for (const line of lines) {
  let entry;
  try { entry = JSON.parse(line); } catch { continue; }
  if (entry.type !== "assistant" || !Array.isArray(entry.message?.content)) continue;
  const joined = entry.message.content.filter((block) => block.type === "text").map((block) => block.text).join("\n");
  if (joined.trim() !== "") text = joined;
}
process.stdout.write(text + "\n");
' "$transcript" > .agent-runs/result.txt || echo "eval-stop: cannot read the transcript" >&2
fi

if [ -d .agent-runs ]; then
  git add .agent-runs || fail "git add failed"
fi
if ! git diff --cached --quiet; then
  git commit -q -m "chore: eval run records" || fail "git commit failed"
fi
[ "$(git rev-parse HEAD)" != "$base" ] || exit 0
branch=$(git log --grep '^eval base ' -1 --format='%(trailers:key=Eval-Branch,valueonly)' | tr -d '[:space:]')
[ -n "$branch" ] || fail "cannot find the Eval-Branch trailer"
git push -q origin "HEAD:refs/heads/$branch" || fail "git push failed"
exit 0
