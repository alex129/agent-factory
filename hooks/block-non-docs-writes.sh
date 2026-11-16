#!/bin/bash
# harness/hooks/block-non-docs-writes.sh
# Curator-only (Design 11). The curator may write only its learnings queue
# file, openspec/learnings/pending/<issue>.md, and under openspec/progress/
# (relative, with an optional "./", or under this repository's absolute
# root). The command parser, the write checks and the fail-safe denials live
# in lib/write-allowlist.sh, shared with block-non-progress-writes.sh.
# Fails closed: a missing library or a missing jq denies the command.

source "$(dirname "${BASH_SOURCE[0]}")/lib/project-root.sh" || exit 2
PROJECT_ROOT=$(project_root) || exit 2
REPO_ROOT=$(cd "$PROJECT_ROOT" && pwd -P) || exit 2
source "$(dirname "${BASH_SOURCE[0]}")/lib/write-allowlist.sh" || exit 2

WRITE_FENCE_ROLE='curator'
ALLOWED_TARGET='^(openspec/progress/[^[:space:]]+|openspec/learnings/pending/[^/]+\.md)$'
WRITABLE_SCOPE='writable roots'
DENY_SCOPE="the curator may write only openspec/learnings/pending/<issue>.md and
under openspec/progress/."
DENY_GUIDANCE="Queue learnings in openspec/learnings/pending/<issue>.md and write your report
under openspec/progress/; the nightly learnings-curator routine applies them to
docs and skills. No other paths are writable. Only the
curator's read commands (cat, rg, grep, ls, head, tail, wc, sed, find, sort,
uniq, diff, jq, echo, printf, read-only git and graphify, the graph unpack
and install commands of the binding) and the parsed writers run; interpreters,
substitutions, globs, unknown commands and wrappers, and compound-command
keywords are denied."

run_write_allowlist_hook
