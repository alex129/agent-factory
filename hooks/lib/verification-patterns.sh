#!/bin/bash
# harness/hooks/lib/verification-patterns.sh
# Shared matching logic for the verification hooks. Sourced, never executed.
# Used by block-verification.sh (reviewer, explore, curator) and
# block-unscoped-verification.sh (implementer).

# Fail closed: without jq the hook cannot read the command, so it denies.
require_jq() {
  if ! command -v jq >/dev/null 2>&1; then
    echo "Blocked: jq is not available, so this hook cannot inspect the command. Install jq." >&2
    exit 2
  fi
}

# Strip wrappers that would hide the real command from the pattern matchers:
# quote characters and backslashes (so p''npm or bash -c "pnpm test" are seen
# as plain words), a leading "cd ... && ", leading "FOO=bar " env assignments,
# and normalize the "--filter=<pkg>" and "-F <pkg>" spellings to "--filter <pkg>".
normalize_command() {
  printf '%s\n' "$1" \
    | tr -d "'\"\\\\" \
    | sed -E 's/^[[:space:]]*cd[[:space:]]+[^&]+[[:space:]]*&&[[:space:]]*//' \
    | sed -E 's/^([A-Z_][A-Z0-9_]*=[^[:space:]]+[[:space:]]+)+//' \
    | sed -E 's/--filter=([^[:space:]]+)/--filter \1/g' \
    | sed -E 's/(^|[[:space:]])-F[[:space:]]+([^[:space:]]+)/\1--filter \2/g'
}

# A single simple command: no chaining, background, pipes, newlines, command
# substitution or redirection. Anything else is never allow-listed.
is_single_simple_command() {
  case "$1" in
    *'&'* | *'|'* | *';'* | *'<'* | *'>'* | *'`'* | *'$('* | *$'\n'* | *$'\r'*) return 1 ;;
  esac
  return 0
}

# The Biome auto-formatter in WRITE mode FIXES files, it is not a pass/fail gate,
# so every role that may edit files may run it, as a single simple command.
# Read-only biome, or a chained biome write, stays blocked.
is_biome_write() {
  is_single_simple_command "$1" && printf '%s\n' "$1" | grep -Eq 'biome([[:space:]]|$).*--write'
}

# A package-manager invocation followed by any global options (--filter X
# repeated, -r/--recursive, -C/--dir X, -w, ...) and an optional "run", so every
# spelling of "pnpm <options> [run] <script>" reaches the script name.
PACKAGE_SCRIPT_PREFIX='(pnpm|npm|yarn)([[:space:]]+(-[^[:space:]]*([[:space:]]+[^-[:space:]][^[:space:]]*)?|run|run-script))*[[:space:]]+'

# Script names that are verification: test (any suffix, as at HEAD), its
# aliases t/tst, and the root type check.
VERIFICATION_SCRIPT='(test[^[:space:]]*|tst([^A-Za-z0-9_:-]|$)|t([^A-Za-z0-9_:-]|$)|ts-check)'

# Verification commands blocked for every role. Each alternative is anchored at
# the start (^), after a separator (| ; & whitespace) or after a subshell or
# substitution opener (( `), so it cannot match inside an unrelated word.
VERIFICATION_BLOCK_PATTERN='(^|[|;&(`[:space:]])(tsc([[:space:]]|$)|'"$PACKAGE_SCRIPT_PREFIX$VERIFICATION_SCRIPT"'|npx[[:space:]]+(jest|vitest|tsc|eslint|biome|prettier|playwright)|(\./)?node_modules/\.bin/(vitest|tsc|jest|eslint|biome|prettier|playwright)|playwright[[:space:]]+test|bun[[:space:]]+test|jest([[:space:]]|$)|vitest([[:space:]]|$)|biome[[:space:]]+(check|ci|lint)|eslint([[:space:]]|$)|prettier[[:space:]]+--(check|write)|e2e([[:space:]]|$)|pytest([[:space:]]|$)|cargo[[:space:]]+test|go[[:space:]]+test|mypy([[:space:]]|$)|ruff[[:space:]]+check)'

is_blocked_verification() {
  printf '%s\n' "$1" | grep -Eq "$VERIFICATION_BLOCK_PATTERN"
}
