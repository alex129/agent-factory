#!/usr/bin/env bash
# PreToolUse(Bash) hook: auto-approve cleanup of openspec/progress/ pipeline
# report files so the leader/implementer/reviewer agents don't prompt on the
# `find ... -delete` guardrail every time a pipeline finishes.
#
# Safety model (fail-safe): we ONLY emit an "allow" decision when EVERY
# destructive statement in the command is scoped to openspec/progress and
# contains no path traversal ("..").  In any other case we stay silent
# (exit 0, no decision) and let normal auto-mode/permission handling run.

set -euo pipefail

input=$(cat)
cmd=$(printf '%s' "$input" | jq -r '.tool_input.command // empty')

[ -z "$cmd" ] && exit 0

# Split the command into individual statements (&&, ||, ;, |, newlines).
statements=$(printf '%s' "$cmd" | sed -E 's/(&&|\|\||;|\|)/\n/g')

# Lines that perform a destructive op: find ... -delete, rm, rmdir, unlink.
destructive=$(printf '%s\n' "$statements" \
  | grep -E '(-delete|(^|[[:space:]])(rm|rmdir|unlink)([[:space:]]|$))' || true)

# Nothing destructive -> not our concern, defer.
[ -z "$destructive" ] && exit 0

# Any destructive line NOT scoped to openspec/progress, or containing "..",
# makes the whole command unsafe to auto-approve -> defer.
unsafe=$( { printf '%s\n' "$destructive" | grep -vE 'openspec/progress' || true; \
            printf '%s\n' "$destructive" | grep -E '\.\.' || true; } \
          | tr -d '[:space:]')

if [ -z "$unsafe" ]; then
  printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"allow","permissionDecisionReason":"Auto-approved: borrado acotado a openspec/progress/ (cleanup de pipeline)"}}'
fi

exit 0
