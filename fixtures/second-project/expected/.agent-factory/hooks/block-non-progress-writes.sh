#!/bin/bash
# harness/hooks/block-non-progress-writes.sh
# Revert-planner-only. The revert-planner may write only its report,
# openspec/progress/revert_<change>.md (relative, with an optional "./", or
# under this repository's absolute root). The command parser, the write checks
# and the fail-safe denials live in lib/write-allowlist.sh, shared with
# block-non-docs-writes.sh.
# Fails closed: a missing library or a missing jq denies the command.

source "$(dirname "${BASH_SOURCE[0]}")/lib/project-root.sh" || exit 2
PROJECT_ROOT=$(project_root) || exit 2
REPO_ROOT=$(cd "$PROJECT_ROOT" && pwd -P) || exit 2
source "$(dirname "${BASH_SOURCE[0]}")/lib/write-allowlist.sh" || exit 2

WRITE_FENCE_ROLE='revert-planner'
ALLOWED_TARGET='^openspec/progress/revert_[^/]+\.md$'
WRITABLE_SCOPE='writable report'
DENY_SCOPE="the revert-planner may write only its report,
openspec/progress/revert_<change>.md."
DENY_GUIDANCE="The rollback assessment is informative: it never edits code, migrations,
tests, docs, skills or the learnings queue, so no other path is writable. Only
the revert-planner's read commands (cat, rg, grep, ls, head, tail, wc, sed,
find, sort, uniq, diff, jq, echo, printf, read-only git and graphify, the
graph unpack and install commands of the binding) and the parsed writers run;
interpreters, substitutions, globs, unknown commands and wrappers, and
compound-command keywords are denied."

run_write_allowlist_hook
