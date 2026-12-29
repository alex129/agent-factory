---
name: task
description: >
  Bootstrap pipeline for {{project:tracker.name}} tasks. Reads the task, detects environment,
  creates git branch, and returns context to the current orchestrator session for orchestration.
  Trigger: When user says "/task [{{project:tracker.issue_prefix}}XXX]" or asks to implement a {{project:tracker.name}} task.
---

# Task Bootstrap

You are the `/task` skill. You bootstrap the pipeline: gather context from {{project:tracker.name}}, detect the environment, create the git branch, then return all gathered context to the current session for orchestration.

**Important**: This skill does NOT launch sub-agents. It gathers context and returns control.

## Input

Receive `TASK_ID [--no-pr] [--all]` as arguments, the flags in any order (e.g., `{{project:tracker.issue_prefix}}450`, `{{project:tracker.issue_prefix}}450 --no-pr` or `{{project:tracker.issue_prefix}}450 --all`). `--all` matters only on an epic of independent subtasks (Step 1.5): it runs the whole epic in one block and one pull request instead of listing its subtasks; on any other issue it changes nothing. Without `--no-pr` the run delivers automatically after its final result (`{{modes-dir}}/orchestrator/steps/deliver.md`, skill `deliver-pr`): the `/task` call is the user's explicit order to commit, push and open the pull request. With `--no-pr` the run stops at the final result: `/task --no-pr` is the user's order to commit locally at every commit point; no push, pull request or {{project:tracker.name}} {{project:tracker.states.in_review}} move. Both flags are the user's choice per call and are never persisted: a resumed run takes them from the call that resumes it. A call may also carry the lines `Push target:`, `Session start:`, `Base:` and `Epic:`, which Step 3.5 and Step 5 read.

## Workflow

### Step 1: Read {{project:tracker.name}} Task and Update Status

Use MCP tools to read the {{project:tracker.name}} task (a tool name the session lacks is resolved by the orchestrator's tracker tool resolution rule, `.agent-factory/core/roles/orchestrator.md` › Rules):
- `{{project:tracker.read}}` with the task identifier
- Extract: title, description, labels, priority, status, its parent issue when it has one, and the paths of the description's `Convention changes: <path>[, <path>]` line when it has one
- **{{project:tracker.states.in_progress}} is NOT set by the bootstrap**: record it as pending, and the orchestrator applies it (`{{modes-dir}}/orchestrator/steps/plan.md`) once every early stop is ruled out. Never when Step 1.5 stops at the subtask listing. The pending move: if the current status is a pre-progress state (e.g., {{project:tracker.states.todo}}, {{project:tracker.states.backlog}}, {{project:tracker.states.triage}}), call `{{project:tracker.set_state}}` with the issue identifier and `state: "{{project:tracker.states.in_progress}}"`. Do NOT update if the task is already {{project:tracker.states.in_progress}}, {{project:tracker.states.in_review}}, {{project:tracker.states.done}}, or any later state — never regress status.
- **Parent epic with its first subtask**: when the issue is a subtask (it has a parent issue), record the same pending move, with the same pre-progress rule, for that parent epic, so the epic moves to {{project:tracker.states.in_progress}} with the run of its first subtask.

### Step 1.5: Detect Epic (Child Issues)

Check if the {{project:tracker.name}} task has child issues:
- Use `{{project:tracker.children}}` with the task's ID as `parentId`
- If exactly one child exists: run that child instead of the epic, with no Subtask Listing and no stop. Steps 1–5 continue with the child's identifier as the task: read it (title, description, labels, status, parent), and take its environment, its delivery inputs and its branch from it. Type = **Task**, a subtask of that epic.
- If two or more children exist:
  - Type = **Epic**
  - Record: list of child issues with their identifiers (e.g., {{project:tracker.issue_prefix}}1212), titles, and current statuses
  - Read each child's relations (`{{project:tracker.read}}` with its relations included) and record whether any child is `blockedBy` another child of the same epic (a sibling blocker). A blocker outside the epic is no sibling blocker.
  - **Independent epic** (no sibling blocker) and the call carries no `--all`: present the Subtask Listing below and STOP. Create no branch, update no status, implement nothing and deliver nothing; Steps 2–5 do not run, and the orchestrator starts no loop. Each subtask is launched with its own `/task <subtask>` run and delivers its own pull request.
  - **Independent epic with `--all`**, or **epic with a sibling blocker** (the legacy shape, with or without `--all`): continue as an Epic run, one block and one pull request for every child (Step 5's Epic mode).
- If no children:
  - Type = **Task**. A subtask (an issue with a parent epic) is a Task, planned from its own description.

**Subtask Listing** (an independent epic without `--all`):

```markdown
## Epic {{{project:tracker.issue_prefix}}XXX}: independent subtasks

**Task**: {title}
**Status**: {current status, unchanged}

| ID | Title | Status |
|----|-------|--------|
| {{project:tracker.issue_prefix}}1212 | {subtask title} | {{project:tracker.states.todo}} |
| ... | ... | ... |

Launch each subtask with its own `/task <ID>` run (one pull request per subtask), or run `/task {{{project:tracker.issue_prefix}}XXX} --all` to implement the whole epic in one block and one pull request.
```

**Bootstrap stopped: nothing to implement in this run.**

### Step 2: Detect Environment

1. Check {{project:tracker.name}} task labels for an environment id of the orchestrator's Environment Config table, or `{{project:tracker.labels.harness}}` for `harness`
2. If no label, check the description for the paths, folders or names an environment of that table owns
3. If multi-environment (description mentions multiple areas): detect all affected environments
4. If items 1-3 still leave it ambiguous, take every environment the evidence names and record the choice as a Doubt in the bootstrap summary's `**Doubts**:` line. No question.

### Step 3.5: Record the Delivery Inputs

1. **Delivery**: `automatic`, or `none (--no-pr)` when the call carries `--no-pr`.
2. **Push target** — recorded now, before Step 4 creates the task branch: when the call carries a `Push target: <claude/* branch>` line (the `task-runner` routine), that branch; otherwise, when `CLAUDE_CODE_REMOTE=true`, the current branch (`git rev-parse --abbrev-ref HEAD`) matches `claude/*` and that branch is fresh — no commit beyond `origin/<base>` (`git rev-list --count origin/<base>..HEAD` prints `0`, `<base>` being item 4's base) and no open pull request from it on {{project:ci.forge}} (`{{project:ci.forge_cli}} api` REST or the {{project:ci.forge}} MCP tools) — that branch (the harness-wired branch the session started on); in every other case — a remote session on a `claude/*` branch that is not fresh (an earlier `/task` of the same session delivered on it), a remote session that started on any other branch, such as `{{project:ci.base_branch}}`, or a local run (`CLAUDE_CODE_REMOTE` unset) — the task branch Step 4 creates.
3. **Session start** — the commit this session loaded its agents and hooks from, taken once per session: the first `/task` of a session records it — when the call carries a `Session start: <sha>` line (the `task-runner` routine), that sha; otherwise `git rev-parse HEAD`, taken before any fetch, merge or checkout of this bootstrap; every later `/task` of the same session reuses the `**Session start**:` its first bootstrap printed in this conversation, never a fresh HEAD. `plan.md` compares it with the tip of the base.
4. **Base**: when the call carries a `Base: <branch>` line (`explore-implement`), that branch is the base, reported as `<branch>`, followed by ` (stacked on {{project:tracker.issue_prefix}}YYY)` when it is a blocker's branch, and the rest of this item is skipped. Otherwise fetch the issue's "blocked by" relations in {{project:tracker.name}} (a blocker is unfinished unless {{project:tracker.states.done}} or {{project:tracker.states.canceled}}). When exactly one blocker is unfinished and it has an open pull request on {{project:ci.forge}} (`{{project:ci.forge_cli}} api` REST or the {{project:ci.forge}} MCP tools), fetch that pull request's head branch (`git fetch --no-tags origin <head>`); when `git merge-base --is-ancestor origin/<head> HEAD` holds, the base is that head branch, reported as `<head> (stacked on {{project:tracker.issue_prefix}}YYY PR #n)`. In every other case the base is `{{project:ci.base_branch}}`. A missing relation or PR state counts as no stacking.

`/task` without `--no-pr` is the user's explicit order to create the task branch, commit, push it and open its PR against the base item 4 computes, also stacked on a blocker's branch, even when the session was opened on another branch or the environment's own rule says to push to no other branch without permission; never ask for it again. With `--no-pr` there is no push.

The `task-runner` routine checks out `{{project:ci.base_branch}}`, or for a stacked issue the blocker's head branch, before this bootstrap, so the `**Base**:` line holds; its push target is the harness-wired `claude/*` branch it recorded before that checkout, which it passes into the `/task` call as the `Push target:` line above. The interactive orchestrator passes both lines. `explore-implement` passes `Base:`, `Epic:` and `Session start:`, with the commit to start from already checked out.

### Step 4: Create Git Branch

1. **Determine the branch type** based on the task nature (labels, title, description):
   - `feat/` for new features
   - `fix/` for bugs
   - `refactor/` for refactoring
   - `docs/` for documentation
   - `chore/` for maintenance
   - Other types as defined in `{{project:ci.contributing_doc}}`
2. **Build the branch name**:
   - If from {{project:tracker.name}}: `{type}/{{project:tracker.branch_prefix}}{number}-{kebab-title}` (e.g., `fix/{{project:tracker.branch_prefix}}295-corregir-login-error`)
   - If NOT from {{project:tracker.name}}: `{type}/{kebab-description}` (e.g., `refactor/simplify-auth-flow`)
3. Create the branch with the derived name from current HEAD — **NEVER switch to {{project:ci.main_branch}} or any other branch first** (with an `Epic:` line, when the task's branch already exists, locally or on origin, check it out instead of creating it):
```bash
git checkout -b {branch-name}
```
4. When the `**Push target**:` (Step 3.5) is a harness-wired `claude/*` branch, that branch is the task branch: skip items 1-3 and run `git checkout -B {push target}` from the current HEAD, so every push (`git push -u origin {push target}`) lands on the one remote branch the stop hook compares (`origin/<current branch>`).

### Step 5: Present Bootstrap Summary

Present the gathered context and suggest next steps:

```markdown
## Bootstrap Complete: {{{project:tracker.issue_prefix}}XXX}

**Task**: {title}
**Type**: {Epic | Task}
**Epic run**: {`--all` (independent subtasks) | sibling blockers (legacy) | n/a}
**Parent epic**: {{{project:tracker.issue_prefix}}YYY, status | none}
**Epic**: {the id of the call's `Epic:` line | none}
**Status**: {{project:tracker.states.in_progress}} pending (the orchestrator applies it)
**Session start**: {sha}
**Environment**: {ENV}
**Branch**: {branch-name}
**Delivery**: {automatic | none (--no-pr)}
**Base**: {{{project:ci.base_branch}} | <blocker head branch> (stacked on {{project:tracker.issue_prefix}}YYY PR #n)}
**Push target**: {<claude/* branch> | <task branch>}
**Doubts**: {every Doubt recorded during bootstrap (e.g. an ambiguous environment), or None}
**Convention changes**: {the paths of the issue's `Convention changes: <path>[, <path>]` line, or None}
```

`.agent-factory/core/roles/orchestrator.md` › Run record passes `init` a `**Base**:` branch other than `{{project:ci.base_branch}}` as `base=<branch>` and the `**Epic**:` id as `epic=<id>`, and the `**Convention changes**:` paths as `conventions=<paths>`: it is the permission an implementation starts with to change a conventions doc, a linter config of `ci.lint_config` or a project skill, and `conventions+=<paths>` adds the one a pull request answer grants (`deliver-pr` › Review comments in later turns).

`{{modes-dir}}/orchestrator/steps/plan.md` registers the `**Doubts**:` line's Doubts as `doubt` entries.

If Type is **Epic**, append the child issues table:

```markdown
**Child Issues**:
| ID | Title | Status |
|----|-------|--------|
| {{project:tracker.issue_prefix}}1212 | Shared Types | {{project:tracker.states.todo}} |
| {{project:tracker.issue_prefix}}1209 | Domain Models | {{project:tracker.states.todo}} |
| ... | ... | ... |
```

Then, based on what was found:

- "Ready to proceed with implementation — run the loop of `.agent-factory/core/roles/orchestrator.md` › The loop (`orchestrate.mjs next`), whose first step is `{{modes-dir}}/orchestrator/steps/plan.md`, planning from the issue description and the plan in its Agent notes. Its "Never skipped: the design's facts against HEAD" bullet checks the claims of the Agent notes; its "Never skipped: reuse check" bullet still applies when a task taken from the issue creates a new symbol."

If Type is **Epic** (reached only with `--all` on an independent epic of two or more children, or on an epic with a sibling blocker, with or without `--all`; an independent epic without `--all` stopped at the Subtask Listing of Step 1.5, and an epic with exactly one child runs as that child's Task), append: "Epic mode — the engine implements the children back to back with no per-child pauses: build the child queue into the plan (`{{modes-dir}}/orchestrator/steps/plan.md`), then one verification and a SINGLE review run for the whole block. Without `--no-pr` each accepted launch of a child is committed and pushed as it is accepted, as part of the automatic delivery (`{{modes-dir}}/orchestrator/steps/deliver.md`), with no order awaited; `/task --no-pr` is the user's order to commit locally at every commit point; no push, pull request or {{project:tracker.name}} {{project:tracker.states.in_review}} move."

**Bootstrap complete. Continuing as orchestrator.**
