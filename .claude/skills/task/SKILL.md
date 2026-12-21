---
name: task
description: >
  Bootstrap pipeline for Linear tasks. Reads the task, detects environment,
  creates git branch, and returns context to the current orchestrator session for orchestration.
  Trigger: When user says "/task [FRE-XXX]" or asks to implement a Linear task.
---

# Task Bootstrap

You are the `/task` skill. You bootstrap the pipeline: gather context from Linear, detect the environment, create the git branch, then return all gathered context to the current session for orchestration.

**Important**: This skill does NOT launch sub-agents. It gathers context and returns control.

## Input

Receive `TASK_ID [--no-pr] [--all]` as arguments, the flags in any order (e.g., `FRE-450`, `FRE-450 --no-pr` or `FRE-450 --all`). `--all` matters only on an epic of independent subtasks (Step 1.5): it runs the whole epic in one block and one pull request instead of listing its subtasks; on any other issue it changes nothing. Without `--no-pr` the run delivers automatically after its final result (`.agent-factory/core/roles/orchestrator.md` › Orchestration Protocol › Delivery, skill `deliver-pr`): the `/task` call is the user's explicit order to commit, push and open the pull request. With `--no-pr` the run stops at the final result, commits only on the user's explicit order, and makes no push, pull request or Linear In Review move. Both flags are the user's choice per call and are never persisted: a resumed run takes them from the call that resumes it.

## Workflow

### Step 1: Read Linear Task and Update Status

Use MCP tools to read the Linear task (a tool name the session lacks is resolved by the orchestrator's tracker tool resolution rule, `.agent-factory/core/roles/orchestrator.md` › Rules):
- ``mcp__Linear__get_issue`` with the task identifier
- Extract: title, description, labels, priority, status, its parent issue when it has one, and the paths of the description's `Convention changes: <path>[, <path>]` line when it has one
- **In Progress is NOT set by the bootstrap**: record it as pending, and the orchestrator applies it (`plan.md` step 6) once every early stop is ruled out. Never when Step 1.5 stops at the subtask listing. The pending move: if the current status is a pre-progress state (e.g., Todo, Backlog, Backlog), call ``mcp__Linear__save_issue`` with the issue identifier and `state: "In Progress"`. Do NOT update if the task is already In Progress, In Review, Done, or any later state — never regress status.
- **Parent epic with its first subtask**: when the issue is a subtask (it has a parent issue), record the same pending move, with the same pre-progress rule, for that parent epic, so the epic moves to In Progress with the run of its first subtask.

### Step 1.5: Detect Epic (Child Issues)

Check if the Linear task has child issues:
- Use ``mcp__Linear__list_issues`` with the task's ID as `parentId`
- If exactly one child exists: run that child instead of the epic, with no Subtask Listing and no stop. Steps 1–5 continue with the child's identifier as the task: read it (title, description, labels, status, parent), and take its environment, its delivery inputs and its branch from it. Type = **Task**, a subtask of that epic.
- If two or more children exist:
  - Type = **Epic**
  - Record: list of child issues with their identifiers (e.g., FRE-1212), titles, and current statuses
  - Read each child's relations (``mcp__Linear__get_issue`` with its relations included) and record whether any child is `blockedBy` another child of the same epic (a sibling blocker). A blocker outside the epic is no sibling blocker.
  - **Independent epic** (no sibling blocker) and the call carries no `--all`: present the Subtask Listing below and STOP. Create no branch, update no status, implement nothing and deliver nothing; Steps 2–5 do not run, and the orchestrator starts no Orchestration Protocol. Each subtask is launched with its own `/task <subtask>` run and delivers its own pull request.
  - **Independent epic with `--all`**, or **epic with a sibling blocker** (the legacy shape, with or without `--all`): continue as an Epic run, one block and one pull request for every child (Step 5's Epic mode).
- If no children:
  - Type = **Task**. A subtask (an issue with a parent epic) is a Task, planned from its own description.

**Subtask Listing** (an independent epic without `--all`):

```markdown
## Epic {FRE-XXX}: independent subtasks

**Task**: {title}
**Status**: {current status, unchanged}

| ID | Title | Status |
|----|-------|--------|
| FRE-1212 | {subtask title} | Todo |
| ... | ... | ... |

Launch each subtask with its own `/task <ID>` run (one pull request per subtask), or run `/task {FRE-XXX} --all` to implement the whole epic in one block and one pull request.
```

**Bootstrap stopped: nothing to implement in this run.**

### Step 2: Detect Environment

1. Check Linear task labels for an environment id of the orchestrator's Environment Config table, or `harness` for `harness`
2. If no label, check the description for the paths, folders or names an environment of that table owns
3. If multi-environment (description mentions multiple areas): detect all affected environments
4. If items 1-3 still leave it ambiguous, take every environment the evidence names and record the choice as a Doubt in the bootstrap summary's `**Doubts**:` line. No question.

### Step 3.5: Record the Delivery Inputs

1. **Delivery**: `automatic`, or `none (--no-pr)` when the call carries `--no-pr`.
2. **Push target** — recorded now, before Step 4 creates the task branch: when the call carries a `Push target: <claude/* branch>` line (the `task-runner` routine), that branch; otherwise, when `CLAUDE_CODE_REMOTE=true`, the current branch (`git rev-parse --abbrev-ref HEAD`) matches `claude/*` and that branch is fresh — no commit beyond `origin/<base>` (`git rev-list --count origin/<base>..HEAD` prints `0`, `<base>` being item 4's base) and no open pull request from it on GitHub (`gh api` REST or the GitHub MCP tools) — that branch (the harness-wired branch the session started on); in every other case — a remote session on a `claude/*` branch that is not fresh (an earlier `/task` of the same session delivered on it), a remote session that started on any other branch, such as `main`, or a local run (`CLAUDE_CODE_REMOTE` unset) — the task branch Step 4 creates.
3. **Session start** — the commit this session loaded its agents and hooks from, taken once per session: the first `/task` of a session records it — when the call carries a `Session start: <sha>` line (the `task-runner` routine), that sha; otherwise `git rev-parse HEAD`, taken before any fetch, merge or checkout of this bootstrap; every later `/task` of the same session reuses the `**Session start**:` its first bootstrap printed in this conversation, never a fresh HEAD. `plan.md` compares it with the tip of the base.
4. **Base**: fetch the issue's "blocked by" relations in Linear (a blocker is unfinished unless Done or Canceled). When exactly one blocker is unfinished and it has an open pull request on GitHub (`gh api` REST or the GitHub MCP tools), fetch that pull request's head branch (`git fetch --no-tags origin <head>`); when `git merge-base --is-ancestor origin/<head> HEAD` holds, the base is that head branch, reported as `<head> (stacked on FRE-YYY PR #n)`. In every other case the base is `main`. A missing relation or PR state counts as no stacking.

`/task` without `--no-pr` is the user's explicit order to create the task branch, commit, push it and open its PR against the base item 4 computes, also stacked on a blocker's branch, even when the session was opened on another branch or the environment's own rule says to push to no other branch without permission; never ask for it again. With `--no-pr` there is no push.

The `task-runner` routine checks out `main`, or for a stacked issue the blocker's head branch, before this bootstrap, so the `**Base**:` line holds; its push target is the harness-wired `claude/*` branch it recorded before that checkout, which it passes into the `/task` call as the `Push target:` line above. The interactive orchestrator passes both lines.

### Step 4: Create Git Branch

1. **Determine the branch type** based on the task nature (labels, title, description):
   - `feat/` for new features
   - `fix/` for bugs
   - `refactor/` for refactoring
   - `docs/` for documentation
   - `chore/` for maintenance
   - Other types as defined in `README.md`
2. **Build the branch name**:
   - If from Linear: `{type}/fre-{number}-{kebab-title}` (e.g., `fix/fre-295-corregir-login-error`)
   - If NOT from Linear: `{type}/{kebab-description}` (e.g., `refactor/simplify-auth-flow`)
3. Create the branch with the derived name from current HEAD — **NEVER switch to main or any other branch first**:
```bash
git checkout -b {branch-name}
```
4. When the `**Push target**:` (Step 3.5) is a harness-wired `claude/*` branch, that branch is the task branch: skip items 1-3 and run `git checkout -B {push target}` from the current HEAD, so every push (`git push -u origin {push target}`) lands on the one remote branch the stop hook compares (`origin/<current branch>`).

### Step 5: Present Bootstrap Summary

Present the gathered context and suggest next steps:

```markdown
## Bootstrap Complete: {FRE-XXX}

**Task**: {title}
**Type**: {Epic | Task}
**Epic run**: {`--all` (independent subtasks) | sibling blockers (legacy) | n/a}
**Parent epic**: {FRE-YYY, status | none}
**Status**: In Progress pending (the orchestrator applies it)
**Session start**: {sha}
**Environment**: {ENV}
**Branch**: {branch-name}
**Delivery**: {automatic | none (--no-pr)}
**Base**: {main | <blocker head branch> (stacked on FRE-YYY PR #n)}
**Push target**: {<claude/* branch> | <task branch>}
**Doubts**: {every Doubt recorded during bootstrap (e.g. an ambiguous environment), or None}
**Convention changes**: {the paths of the issue's `Convention changes: <path>[, <path>]` line, or None}
```

`.agent-factory/core/roles/orchestrator.md` › Orchestration Protocol › Read context and record metrics passes the `**Convention changes**:` paths to `init` as `conventions=<paths>`: it is the only permission an implementation has to change a conventions doc or a project skill.

`.agent-factory/core/roles/orchestrator.md` › Orchestration Protocol › Present and record the plan registers the `**Doubts**:` line's Doubts as `doubt` entries.

If Type is **Epic**, append the child issues table:

```markdown
**Child Issues**:
| ID | Title | Status |
|----|-------|--------|
| FRE-1212 | Shared Types | Todo |
| FRE-1209 | Domain Models | Todo |
| ... | ... | ... |
```

Then, based on what was found:

- "Ready to proceed with implementation — start the Orchestration Protocol at `.claude/agent-modes/orchestrator/plan.md` › Explore before planning, planning from the issue description and the plan in its Agent notes. Its "Never skipped: the design's facts against HEAD" bullet checks the claims of the Agent notes; its "Never skipped: reuse check" bullet still applies when a task taken from the issue creates a new symbol."

If Type is **Epic** (reached only with `--all` on an independent epic of two or more children, or on an epic with a sibling blocker, with or without `--all`; an independent epic without `--all` stopped at the Subtask Listing of Step 1.5, and an epic with exactly one child runs as that child's Task), append: "Epic mode — the Orchestration Protocol implements the children back to back with no per-child pauses: build the child queue (`.agent-factory/core/roles/orchestrator.md` › Orchestration Protocol › Build the work queue), explore before planning (`.claude/agent-modes/orchestrator/plan.md` › Explore before planning), implement every child, then run verification and a SINGLE review for the whole block. Without `--no-pr` each accepted batch of a child is committed and pushed as it is accepted (`.claude/agent-modes/orchestrator/implement.md` › Commit point), as part of the automatic delivery (`.agent-factory/core/roles/orchestrator.md` › Orchestration Protocol › Commit phase and › Delivery), with no order awaited; with `--no-pr` one commit per child is created at the end, only when the user explicitly asks to commit, and no push, pull request or Linear In Review move follows."

**Bootstrap complete. Continuing as orchestrator.**
