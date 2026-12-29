# Hooks

Hooks are what make the roles' limits real: a prompt asks an agent to stay in its lane, a hook refuses the tool call when it does not. The core hooks live in [`hooks/`](../hooks) and are wired from [`roles.yaml`](../roles.yaml); the build writes them into `.claude/settings.json` (Claude Code) and into the lists `.codex/hooks/dispatch.json` that the dispatcher `codex-dispatch` reads (Codex). The guards refuse a call with exit code `2` and a `Blocked: …` message that tells the agent what to do instead (on Claude Code, `danger-guard` answers with a permission decision instead).

The core hooks are TypeScript sources bundled to `.agent-factory/bin/hooks/<name>.mjs` and need only Node and git. Node is required for them to block: without `node` on `PATH` the command exits 127, which the provider treats as a non-blocking error. Those that inspect a write or a command exit 2 when they crash, instead of letting the call through (`block-source-writes` reads a payload it cannot parse as an empty one and lets it through). `danger-guard` answers a crash, malformed input included, with `danger-guard could not inspect the command: …`. The hooks that read project facts read the generated `.agent-factory/binding.json`.

`.claude/settings.json` also carries `permissions.deny` rules (Claude Code only; Codex gets none): edits of the generated copies, reads of the `.env` files and the forge's merge tool (see [Configuration › `permissions`](configuration.md#permissions)).

## Which hooks run where

| Hook | Event | Runs for |
|---|---|---|
| `danger-guard` | before a tool call | every agent |
| `record-agent-session` | prompt submit, stop, sub-agent start and stop | every session |
| `start-otel-receiver` | session start | every session |
| `require-report` | sub-agent handback | every sub-agent except `Explore` |
| `require-end` | stop | the main session |
| `block-source-writes` | before a tool call | `orchestrator` and every read-only role |
| `block-non-progress-writes` | before a tool call | the read-only roles: `reviewer`, `reviewer-security`, `design-reviewer`, `finding-verifier`, `proposal-reviewer`, `revert-planner`, `deliverer`, `explore`, `verify-runner` |
| `block-verification` | before a tool call | the read-only roles except `verify-runner` |
| `block-unscoped-runs` | before a tool call | `developer` |
| `block-test-writes` | before a tool call | `developer` |
| `block-convention-writes` | before a tool call | `developer` |
| `require-run-record` | before a tool call | `developer` |
| `require-verify-wrapper` | before a tool call | `verify-runner` |

## What each hook blocks, and why

### `danger-guard`

Irreversible shell commands. It unwraps the command (quotes, `bash -c`, chained segments) and matches each segment against these rules:

| Rule | Blocks | Why |
|---|---|---|
| `git-reset-hard` | `git reset --hard` | Throws away uncommitted work and moves the branch with no undo |
| `git-push-force` | `git push --force` (and `--force-with-lease`) | Overwrites shared remote history |
| `git-push-delete` | Deleting a remote branch | Deletes a branch on the remote |
| `git-clean` | `git clean` that deletes | Permanently deletes untracked files |
| `git-discard-all` | Discarding every change in the working tree | No way back for uncommitted work |
| `git-branch-force-delete` | `git branch -D` | Deletes a branch even when its work was never merged |
| `recursive-delete-dangerous` | `rm -r` of the home directory, the repository or an ancestor, a `.git` directory, or an unprovable glob | Unrecoverable deletion outside the work |
| `recursive-delete-unprovable` | `rm -r` of a target held in a variable or command substitution | It cannot be proven safe before it runs |
| `cd-with-redirection` | `cd` plus an output redirection in one command | A shape that triggers a manual approval prompt no setting can silence |
| `prisma-reset` | `prisma migrate reset`, `prisma db push --force-reset` or `--accept-data-loss` | Drops and recreates the database |
| `sql-drop` | `DROP DATABASE/SCHEMA/TABLE` or `TRUNCATE` through `psql` / `mysql` | Drops or empties data |
| `infra-destroy` | `terraform destroy`, removing Docker volumes, `docker compose down -v` | Destroys infrastructure or data volumes |
| `pr-merge` | `gh pr merge`, `glab mr merge`, a `gh api` call that PUTs `…/merge` or `…/auto_merge`, or a GraphQL `mergePullRequest` / `enablePullRequestAutoMerge` | Publishes the change to its base branch; a read of the merge state is not matched |
| `git-push-protected` | `git push` to the `ci.base_branch` or `ci.main_branch` of the binding (by destination ref, `--all`, `--mirror`, or no refspec or `HEAD` while on one of them) | Bypasses the pull request; with no branches in the binding it never matches |
| `git-commit-amend` | `git commit --amend` | Rewrites a commit that may be pushed |
| `git-stash-drop` | `git stash drop` and `git stash clear` | Deletes stashed work with no undo |

A command run through `run-state.mjs verify <gate|final> -- <command>` is matched on its inner command. Each message names a safe alternative. `recursive-delete-unprovable` and `cd-with-redirection` are always denied. On Claude Code the others ask for confirmation in an attended session and are denied in an unattended one (a cloud session without a person watching). On Codex, whose hooks can only deny, they are denied with a message telling the agent to ask the person in chat to run the command. When a command is denied, the orchestrator records a Doubt and continues without it.

### `block-source-writes <role>`

The optional role argument names the role the hook belongs to. With it, only that role's own calls are fenced: a call whose `agent_type` names another agent passes, because Claude Code runs the main agent's frontmatter hooks inside its sub-agents too. Without it, or with no `agent_type` in the call, every call is fenced. The orchestrator wires it with `orchestrator`, the read-only roles without argument, and Codex without argument.

Writes to a code root (`code_roots` of the binding) from the shell: redirections, `tee`, `sed -i`, `cp`/`mv`, and `apply_patch` targets. The orchestrator orchestrates and reviewers review; code changes go to the developer. Three exceptions pass (the `tasks/<name>.md` one only in a command that changes into no directory with `cd` or `pushd`): a single quoted heredoc that writes one report under `.agent-runs/` or feeds `node .agent-factory/bin/run-state.mjs entry <decision|followup|doubt>`, the log redirection of the final verification run, and a write of exactly one file `tasks/<name>.md` (name of letters, digits, `_`, `.` and `-`, no `..`), by heredoc or redirection, which the file tracker needs for the orchestrator and the deliverer under any binding, Codex included. Without a readable binding, every write-shaped command is blocked. With a code root of `.` or `./` (the repository root), every write-shaped command and patch is blocked except writes into `.agent-runs/` and the `tasks/<name>.md` exception above: a redirection, an append or a patch header whose target is a path under `.agent-runs/` (subdirectories included, no `..` or dot-prefixed segment) passes.

### `block-non-progress-writes`

Any file write (Write, Edit, notebook edit, `apply_patch`) outside `.agent-runs/`. The read-only roles write only their reports.

### `block-verification`

Test, type-check and lint commands (`pnpm test`, `tsc`, `vitest`, `jest`, `playwright test`, `eslint`, `biome check`, `pytest`, `cargo test`, `go test`, `ruff check` and more). Verification belongs to the `verify-runner`, which the orchestrator launches once the batches are done; the others read its report. The Biome formatter in write mode passes: it fixes formatting, it is not a gate.

### `block-unscoped-runs <role>`

For the developer, the same verification commands are allowed only in the scoped shapes the binding defines (one unit test file of an environment with the `run_file` of its `unit` entry, one evidence title on one evidence file). When the `unit` entry declares `dir`, the file path is relative to it, and the file must exist there and match the unit globs. Unscoped runs, directories or globs, extra flags, package selectors, the root type-check, package test scripts and the suites of the test kinds are refused: scoped checks are feedback, and the block-level verification is the orchestrator's.

### `block-test-writes`

The guard of the red tests of the developer's `cycle` launch and of the protected tests of a run. The `orchestrate.mjs red` op writes `.agent-runs/red-lock_<env>.md` (one per environment) when it commits the red tests, listing them, one project-relative path per line (`- ` and backticks allowed, `#` and blank lines ignored); the engine deletes the file when it accepts the launch. While any `.agent-runs/red-lock_*.md` exists, the hook blocks the developer's writes, deletes and moves (file tools, `apply_patch`, redirections, `cp`, `mv`, `rm`, and `git` commands that restore paths) of every file a lock file lists, and its writes to the lock files themselves. The engine also keeps `.agent-runs/red-lock_protected_tests.md`, listing the files of the plan's `protectedTests`, on every `next` of the run and removes it when the run prints its last step (`done` or `stopped`); an upheld dispute, the accepted launch and `red` never change it, and its refusal says the issue gives the test as the rule and that new cases go in another test file. It blocks nothing else: new test files, test support and unlocked test files stay writable. With no lock file (the contract and red phases, a fix round or an entry exempt from the red phase, in a run that protects no test) it does nothing. The developer makes the red tests pass without editing them; a test it disputes it reports, and the orchestrator removes it from the lock when it upholds the dispute.

### `block-convention-writes`

Developer writes (file tools, `apply_patch`, redirections, `cp`, `git` commands that restore paths) to the project conventions, which the build lists in `.agent-factory/binding.json` under `conventions`:

- **Sources** (`conventions.sources`): the conventions doc of each environment (its docs path and conventions file, not the rest of the docs folder), the design conventions doc when the binding sets one, the linter config files of `ci.lint_config` (none when it is `none` or missing), and `.agents/skills/`. A write is blocked unless the run record's `conventions` line lists the path or a directory above it. The line comes from the issue: a line `Convention changes: <path>[, <path>]` in its description, which the orchestrator passes to `run-state.mjs init conventions=<paths>` (comma-separated, no spaces) and `init --resume` keeps. A second grant comes from the pull request: when someone with write permission in the repository answers a Follow-up with «do it in this pull request», the orchestrator runs `run-state.mjs conventions+=<paths>` with the paths that Follow-up names, which appends a new `conventions` line with the earlier paths plus those; the hook reads the last line. A write to another file of a docs folder is not blocked.
- **Generated copies and the binding** (`conventions.generated`): `.claude/skills/`, `.codex/skills/`, `.claude/rules/`, `CLAUDE.md`, `AGENTS.md`, each app's `apps/<app>/AGENTS.md` and `harness/project.yaml` are blocked even when the line lists them; neither `Convention changes:` nor a pull request answer grants them. Only the run record of `/setup` (its `issue` line is `setup`) grants them, by listing the path in its `conventions` line.
- **The run record**: a write to `.agent-runs/metrics_none.md`, any Bash command that runs a `run-state.mjs` subcommand other than `reply` and any `orchestrate.mjs` subcommand other than `red` are blocked: only the orchestrator, the `red` op and the `reply` op write the run record. `run-state.mjs reply` is the one `run-state.mjs` call every role may run. The record also holds the run's `base` and `epic` lines (`run-state.mjs init base=<branch> epic=<id>`, the `base=<branch>` op), which the engine reads: `base` replaces the project base, and with `epic` the `done` step prints `Next: /explore-implement <epic>`. A fresh `init` archives an earlier run under `.agent-runs/done/<issue>/`, `run-state.mjs restore <issue>` brings it back, and `orchestrate.mjs unstack` syncs a stacked branch and writes the project base in the record (see [Usage](reference.md#usage)).

The agent reports the blocked write under `Issues` and the orchestrator decides. `/create-issue` writes the `Convention changes:` line when a plan task edits a protected path, and `/setup` passes its own `conventions=` to the `init` it runs.

### `require-run-record`

Code writes by the developer while there is no run record of the current branch: the file tools (Write, Edit, notebook edit, `apply_patch`) outside `.agent-runs/`, and the Bash writes into a code root (redirections, `tee`, `sed -i`, `cp`/`mv`). The record is current when `node .agent-factory/bin/run-state.mjs check-run` exits 0: `.agent-runs/metrics_none.md` exists and its `branch` line names the current branch (a record with no `branch` line counts as current; `end` lines are ignored). The orchestrator's `init` writes the `branch` line.

With a current record the hook exits 0 and delegates nothing. Without one it runs `block-non-progress-writes` and `block-source-writes` on the same call and, when either blocks, exits 2 with `Blocked: no run record for this branch…`: the agent replies `blocked` naming the missing record and the orchestrator answers with `init` and a relaunch. A write under `.agent-runs/` and a Bash read pass; an absolute `file_path` or `notebook_path` under the project root reaches the delegated hooks relative to the root, so an absolute `<project>/.agent-runs/…` path passes and an absolute path under a code root is still blocked.

Accepted limits: in Claude Code a built-in general-purpose sub-agent has no role hooks (the orchestrator's rules forbid launching it); the Bash fence does not see writes by `node -e`, `python -c` or `perl -pi`, nor Bash writes outside the code roots. It lets the call through when `node` or `.agent-factory/bin/run-state.mjs` is missing.

### `require-verify-wrapper`

The verify-runner's fence for the verified green. A Bash command that matches a check or kind `run` template the binding declares (`environments[].checks`, `harness_checks`, `tests.kinds[].checks` and `.run` of `.agent-factory/binding.json`, each `<...>` placeholder matching any text; `harness_checks` holds the harness row's checks and, when `tests.verification.harness` ends in ` && ` followed by `tests.verification.harness_test`, that command without this ending), or one of the verification patterns of `block-verification`, and is not a `node .agent-factory/bin/run-state.mjs verify <gate|final> -- <command>` call, exits 2 with `Blocked: …` naming that shape. The unit `run_file` of an environment is also a gate command. A bare call is allowed only for the solo re-run, the unit `run_file` that matches no check; with `dir` its files must exist under that folder and match the unit globs. A wrapped call whose inner command matches no declared template is refused too, so `verify gate -- true` records nothing. For a unit run of an environment with `dir` the wrapper rewrites each file relative to it, drops and prints a file that exists outside it, and refuses a file that exists nowhere; when no kept file is a unit test, or no file on disk is one for the whole unit `run`, it prints `not run — no unit test file`, exits 0 and records nothing. The wrapper records each command's outcome against the worktree tree in the run record, and `run-state.mjs end=approved` refuses unless the current tree has a gate PASS for every command with a gate line (a failure of a file the block did not change is accepted with `verify-accept`); once an end run was accepted, only the gate lines after the last one count. It blocks when `node` is missing or the call cannot be read.

Any command carrying a heredoc operator (`<<`, `<<-`, `<<<`) is refused, checked on the raw command: the verify-runner writes its report through the file tool.

Any command whose raw text holds a `$`, a backtick, a `{`, a `}` or a backslash (quoted or not, a backslash-newline included) is refused too: write the declared command plain, on one line, through the wrapper.

### `require-report`

A sub-agent handback that does not follow the reply contract: the first line must be `<done|blocked|intent|APPROVED|CHANGES_REQUESTED> -> <path>`, the path a `.md` report under `.agent-runs/` that exists and is no longer `Status: in progress`, and the message at most five lines. A relative path resolves from the git top level. When a launch file `.agent-runs/launch_<name>.md` names the report in its `Reply:` line, the record that line names must also hold `reply <report path> <word>` after the last `launch <name>` line (`run-state.mjs check-reply`, run when `.agent-factory/bin/run-state.mjs` exists); with no such launch file this part passes. The hook is wired for Claude Code only. A sub-agent declares the word with `node .agent-factory/bin/run-state.mjs reply <report path> <word>` (plus `--record <file>` as its launch file says), which writes the report's status line; the step engine reads the reply from that record, never from the report, with one exception: on a resumed run record (no `plan start` line, as `init --resume` writes it) that holds no `launch <name>` line for a launch, a report whose first line is `Status: <reply word>` is kept and the engine records that launch and reply itself. On a resumed record a commit point also makes no commit when a commit of the block already has its subject and the `Agent-Environment` trailer of its environment; uncommitted edits stay in the worktree. This keeps the orchestrator reading reports, not chat.

### `require-end`

A stop of the main session while `.agent-runs/metrics_none.md` exists, belongs to the current branch (`run-state.mjs check-run` runs before `check-end`; only a `check-run` exit of 2, another branch or a missing record, lets the stop through; any other non-zero status, such as a crash, falls through to the end-line and phase logic) and the transcript mentions that file. With no line starting `end `, it exits 2 with a reason naming the last phase with a `start` and no `end`, saying steps 7.5, 7.8, 8–9 and 10 run at every size and with every exemption, and to continue from that phase and write `end <reason>` at step 10 (`end early` or `end needs-decision` on a step-5 stop).

With an `end ` line, the hook runs `node .agent-factory/bin/run-state.mjs check-end` from the project root, which checks the latest `end` line against the same file (never `review_none.md`). `end approved`, `end stalled` and `end needs-decision` need a line matching `^round [0-9]+ (first|fix) end ` (the one `finalize` appends); `end approved` also needs no open Doubt (a `doubt q<n>` line with no `close q<n>` line). `end early` needs no `implement start` line, or a `verificationFailures` counter (the latest line wins) of 2 or more, a `round … end` line, or a `failed <name>` line (the engine writes one per launch whose second failure ends the run); any other reason fails. `run-state.mjs` applies the same rule when it writes an `end=` op. When `check-end` passes the hook lets the stop through; otherwise `check-end` exits 2 and the hook exits 2 with its reason on stderr.

It lets the stop through when `stop_hook_active` is true, when the metrics file is missing, when the transcript is missing or never mentions the file, when the payload cannot be read, and when `.agent-factory/bin/run-state.mjs` is missing. It is declared in `global_stop_hooks` of `roles.yaml`.

### `record-agent-session` and `start-otel-receiver`

They block nothing. `record-agent-session` records the session for the token metrics, and only while `.agent-runs/tokens.md` exists. `start-otel-receiver` starts the local OpenTelemetry receiver (`.agent-factory/bin/otel-receiver.mjs`) in the background when it is not already answering. Both exit quietly when they fail.

## Accepted limits

Claude Code Project threads and multi-repository cloud sessions do not load the repository's `.claude/settings.json`, so neither the hooks nor the `permissions.deny` rules apply there. No canary checks for it: run the harness in sessions that load the repository's settings.

## Project hooks

A project adds its own hooks as `harness/hooks/<name>.sh` and declares them in the binding (`hooks.session_start`, `hooks.stop`, `hooks.global`, `hooks.roles.<role>`; see [Configuration › `hooks`](configuration.md#hooks)). Claude Code runs core hooks with `node` from `$CLAUDE_PROJECT_DIR/.agent-factory/bin/hooks` and project hooks from `$CLAUDE_PROJECT_DIR/harness/hooks`; the Codex dispatcher does the same. A name in both places fails the build.

## Third-party code

The guard and shell parsing libraries of `hooks/lib/` are ported from `rsc-harness` (MIT), and the notice ships as `.agent-factory/bin/hooks/LICENSE.rsc-harness`; see [`hooks/lib/LICENSE.rsc-harness`](../hooks/lib/LICENSE.rsc-harness) and the reference's [Third-party code in the guard](reference.md#third-party-code-in-the-guard).
