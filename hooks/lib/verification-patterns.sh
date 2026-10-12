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
# so every role that may edit files may run it, as a single simple command that
# carries a standalone --write token and whose command word is exactly biome,
# node_modules/.bin/biome or ./node_modules/.bin/biome, or exactly biome after
# pnpm, npx or pnpm exec ("npx exec" runs the package exec, not Biome).
# Another executable that only happens to be named biome, a read-only biome,
# or a chained biome write stays blocked.
is_biome_write() {
  is_single_simple_command "$1" || return 1
  local -a words
  read -ra words <<< "$1"
  while [ "${#words[@]}" -gt 0 ] && [[ "${words[0]}" =~ ^[A-Za-z_][A-Za-z0-9_]*= ]]; do
    words=("${words[@]:1}")
  done
  case "${words[0]}" in
    pnpm)
      words=("${words[@]:1}")
      [ "${words[0]}" = "exec" ] && words=("${words[@]:1}")
      [ "${words[0]}" = "biome" ] || return 1
      ;;
    npx)
      words=("${words[@]:1}")
      [ "${words[0]}" = "biome" ] || return 1
      ;;
    biome | node_modules/.bin/biome | ./node_modules/.bin/biome) ;;
    *) return 1 ;;
  esac
  local word
  for word in "${words[@]:1}"; do
    [ "$word" = "--write" ] && return 0
  done
  return 1
}

# A vitest unit-project selector placed right after "vitest run": the
# --project=<name> or --project <name> spelling, where <name> is a unit
# project (web "unit", backend "unit-fast"/"unit-isolated"). Prints how many
# leading words form the selector (0, 1 or 2) so the caller can skip them.
# Any other project (storybook, ...) is not a selector and stays blocked.
UNIT_PROJECT_NAME='^unit(-[A-Za-z0-9]+)*$'

unit_project_selector_width() {
  if [[ "$1" == --project=* ]] && [[ "${1#--project=}" =~ $UNIT_PROJECT_NAME ]]; then
    echo 1
  elif [ "$1" = "--project" ] && [[ "$2" =~ $UNIT_PROJECT_NAME ]]; then
    echo 2
  else
    echo 0
  fi
}

# A package-manager invocation followed by any global options (--filter X
# repeated, -r/--recursive, -C/--dir X, -w, ...) and an optional "run", so every
# spelling of "pnpm <options> [run] <script>" reaches the script name.
PACKAGE_SCRIPT_PREFIX='(pnpm|npm|yarn)([[:space:]]+(-[^[:space:]]*([[:space:]]+[^-[:space:]][^[:space:]]*)?|run|run-script))*[[:space:]]+'

# Script names that are verification: test (any suffix, as at HEAD), its
# aliases t/tst, the e2e suites (any suffix) and the root type check.
VERIFICATION_SCRIPT='(test[^[:space:]]*|tst([^A-Za-z0-9_:-]|$)|t([^A-Za-z0-9_:-]|$)|e2e[^[:space:]]*|ts-check)'

# Yarn's per-workspace spellings: "yarn workspace <name> [run] <script>" and
# "yarn workspaces foreach|run ... <script>".
YARN_WORKSPACE_PREFIX='yarn([[:space:]]+-[^[:space:]]*)*[[:space:]]+(workspace[[:space:]]+[^[:space:]|;&]+|workspaces[[:space:]]+(foreach|run)([[:space:]]+[^[:space:]|;&]+)*)[[:space:]]+(run[[:space:]]+)?'

# Nx runs package.json scripts as inferred targets, and its "build" and
# "deploy" targets depend on "test" (nx.json targetDefaults), so an nx command
# naming any of these targets launches verification.
NX_TARGET='(test[^[:space:],]*|e2e[^[:space:],]*|ts-check|build[^[:space:],]*|deploy[^[:space:],]*)'

# What may launch nx: pnpm/npm/yarn with options, exec or dlx; npx with
# options; or the local node_modules/.bin path.
NX_LAUNCHER='((pnpm|npm|yarn)([[:space:]]+(-[^[:space:]]*([[:space:]]+[^-[:space:]][^[:space:]]*)?|exec|dlx))*[[:space:]]+|npx([[:space:]]+-[^[:space:]]*)*[[:space:]]+|(\./)?node_modules/\.bin/)'

# Where nx sits in command position: at the start, after a separator or an
# opener, or after a wrapper (env, time, timeout <n>, xargs, sh -c, ...).
NX_COMMAND_START='(^|[|;&(`])[[:space:]]*|(^|[|;&(`[:space:]])(env|time|nohup|exec|command|nice|xargs|timeout[[:space:]]+[^[:space:]]+|[a-z]*sh[[:space:]]+-[A-Za-z]*c)[[:space:]]+'

# An nx command whose target is positional ("nx e2e web"), after
# "run <project>:" or "<project>:", or given through -t/--target(s), as one
# value or a comma list. A plain word "nx" in a read ("rg nx apps") does not
# match because it is not in command position.
NX_BLOCK_PATTERN='(('"$NX_COMMAND_START"')'"$NX_LAUNCHER"'?|[|;&(`[:space:]]'"$NX_LAUNCHER"')nx[[:space:]]+([^|;&<>]*[[:space:]:=,])?'"$NX_TARGET"

# Verification commands blocked for every role. Each alternative is anchored at
# the start (^), after a separator (| ; & whitespace) or after a subshell or
# substitution opener (( `), so it cannot match inside an unrelated word.
VERIFICATION_BLOCK_PATTERN='(^|[|;&(`[:space:]])(tsc([[:space:]]|$)|'"$PACKAGE_SCRIPT_PREFIX$VERIFICATION_SCRIPT"'|'"$YARN_WORKSPACE_PREFIX$VERIFICATION_SCRIPT"'|npx[[:space:]]+(jest|vitest|tsc|eslint|biome|prettier|playwright)|(\./)?node_modules/\.bin/(vitest|tsc|jest|eslint|biome|prettier|playwright)|playwright[[:space:]]+test|bun[[:space:]]+test|jest([[:space:]]|$)|vitest([[:space:]]|$)|biome[[:space:]]+(check|ci|lint)|eslint([[:space:]]|$)|prettier[[:space:]]+--(check|write)|pytest([[:space:]]|$)|cargo[[:space:]]+test|go[[:space:]]+test|mypy([[:space:]]|$)|ruff[[:space:]]+check)'

is_blocked_verification() {
  printf '%s\n' "$1" | grep -Eq "$VERIFICATION_BLOCK_PATTERN" \
    || printf '%s\n' "$1" | grep -Eq "$NX_BLOCK_PATTERN"
}
