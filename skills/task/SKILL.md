---
name: task
description: >
  Bootstrap pipeline for {{project:tracker.name}} tasks. Reads the task, detects environment, resolves OpenSpec reference,
  creates git branch, and returns context to the current leader session for orchestration.
  Trigger: When user says "/task [{{project:tracker.issue_prefix}}XXX]" or asks to implement a {{project:tracker.name}} task.
---

# Task Bootstrap

You are the `/task` skill. You bootstrap the pipeline: gather context from {{project:tracker.name}}, detect the environment, resolve any OpenSpec reference, create the git branch, then return all gathered context to the current session for orchestration.

**Important**: This skill does NOT launch sub-agents. It gathers context and returns control.

## Input

Receive `LINEAR_TASK_ID [--no-pr] [--all]` as arguments, the flags in any order (e.g., `{{project:tracker.issue_prefix}}450`, `{{project:tracker.issue_prefix}}450 --no-pr` or `{{project:tracker.issue_prefix}}450 --all`). `--all` matters only on an epic of independent subtasks (Step 1.5): it runs the whole epic in one block and one pull request instead of listing its subtasks; on any other issue it changes nothing. Without `--no-pr` the run delivers automatically after its final result (leader Protocol step 13, skill `deliver-pr`): the `/task` call is the user's explicit order to commit, push and open the pull request. With `--no-pr` the run stops at the final result, commits only on the user's explicit order, and makes no push, pull request, archive or {{project:tracker.name}} {{project:tracker.states.in_review}} move. Both flags are the user's choice per call and are never persisted: a resumed run takes them from the call that resumes it.

## Workflow

### Step 1: Read {{project:tracker.name}} Task and Update Status

Use MCP tools to read the {{project:tracker.name}} task:
- `mcp__{{project:tracker.connector}}__get_issue` with the task identifier
- Extract: title, description, labels, priority, status, and its parent issue when it has one
- **Update to {{project:tracker.states.in_progress}}** — only after Step 1.5, and never when Step 1.5 stops at the subtask listing: if the current status is a pre-progress state (e.g., {{project:tracker.states.todo}}, {{project:tracker.states.backlog}}, {{project:tracker.states.triage}}), call `mcp__{{project:tracker.connector}}__save_issue` with the issue identifier and `state: "{{project:tracker.states.in_progress}}"`. Do NOT update if the task is already {{project:tracker.states.in_progress}}, {{project:tracker.states.in_review}}, {{project:tracker.states.done}}, or any later state — never regress status.
- **Parent epic with its first subtask**: when the issue is a subtask (it has a parent issue), apply the same update, with the same pre-progress rule, to that parent epic, so the epic moves to {{project:tracker.states.in_progress}} with the run of its first subtask.

### Step 1.5: Detect Epic (Child Issues)

Check if the {{project:tracker.name}} task has child issues:
- Use `mcp__{{project:tracker.connector}}__list_issues` with the task's ID as `parentId`
- If children exist (count > 0):
  - Type = **Epic**
  - Record: list of child issues with their identifiers (e.g., {{project:tracker.issue_prefix}}1212), titles, and current statuses
  - Read each child's relations (`mcp__{{project:tracker.connector}}__get_issue` with its relations included) and record whether any child is `blockedBy` another child of the same epic (a sibling blocker). A blocker outside the epic is no sibling blocker. From the same call, record each child's `Depends on:` line when its description carries one (the line `openspec-to-linear` writes for a legacy subtask).
  - **Independent epic** (no sibling blocker) and the call carries no `--all`: present the Subtask Listing below and STOP. Create no branch, update no status, implement nothing and deliver nothing; Steps 2–5 do not run, and the leader starts no Orchestration Protocol. Each subtask is launched with its own `/task <subtask>` run and delivers its own pull request.
  - **Independent epic with `--all`**, or **epic with a sibling blocker** (the legacy shape, with or without `--all`): continue as an Epic run, one block and one pull request for every child (Step 5's Epic mode).
- If no children:
  - Type = **Task**. A subtask (an issue with a parent epic) is a Task: its run is scoped to the section its `## OpenSpec` block names (Step 3).

**Subtask Listing** (an independent epic without `--all`):

```markdown
## Epic {{{project:tracker.issue_prefix}}XXX}: subtasks

**Task**: {title}
**Status**: {current status, unchanged}

| ID | Title | Status | Depends on |
|----|-------|--------|------------|
| {{project:tracker.issue_prefix}}1212 | {subtask title} | {{project:tracker.states.todo}} | {the child's `Depends on:` line, or —} |
| ... | ... | ... | ... |

Launch each subtask with its own `/task <ID>` run (one pull request per subtask); a subtask with a `Depends on:` line is launched after the subtask it names, once that one is delivered. Or run `/task {{{project:tracker.issue_prefix}}XXX} --all` to implement the whole epic in one block and one pull request.
```

**Bootstrap stopped: nothing to implement in this run.**

### Step 2: Detect Environment

1. Check {{project:tracker.name}} task labels for an environment id of the leader's Environment Config table, or `{{project:tracker.labels.harness}}` for `harness`
2. A change (resolved in Step 3) whose `tasks.md` sections are all `## N. Harness: <area>` is `harness`
3. If no label, check description for keywords (e.g., "API endpoint" → backend, "component" → web/mobile, "domain model" → shared)
4. If multi-environment (description mentions multiple areas): detect all affected environments
5. If items 1-4 still leave it ambiguous, take every environment the evidence names and record the choice as a Doubt in the bootstrap summary's `**Doubts**:` line. No question.

### Step 3: Detect OpenSpec Reference and Scope

Check if the task description contains an `## OpenSpec` reference:
- **Section-level**: `` `openspec/changes/{change_name}/tasks.md` — Section N ``
- **Change-level**: `` `openspec/changes/{change_name}/` ``

Record what was found (change name, scope) for the bootstrap summary.

**Determine scope:**
- If the reference is **section-level** (`— Section N`): scope is `section` with the section number(s).
- If the reference is **change-level** (no section suffix): scope is `full`.
- If no reference found: scope is `N/A`.

### Step 3.5: Record the Delivery Inputs

1. **Delivery**: `automatic`, or `none (--no-pr)` when the call carries `--no-pr`.
2. **Push target** — recorded now, before Step 4 creates the task branch: when `CLAUDE_CODE_REMOTE=true` and the current branch (`git rev-parse --abbrev-ref HEAD`) matches `claude/*`, that branch (the harness-wired branch the session started on); in every other case — a remote session that started on any other branch, such as `{{project:ci.base_branch}}`, or a local run (`CLAUDE_CODE_REMOTE` unset) — the task branch Step 4 creates.
3. **Base**: fetch the issue's "blocked by" relations in {{project:tracker.name}} (a blocker is unfinished unless {{project:tracker.states.done}} or {{project:tracker.states.canceled}}). When exactly one blocker is unfinished and it has an open pull request on {{project:ci.forge}} (`{{project:ci.forge_cli}} api` REST or the {{project:ci.forge}} MCP tools), fetch that pull request's head branch (`git fetch --no-tags origin <head>`); when `git merge-base --is-ancestor origin/<head> HEAD` holds, the base is that head branch, reported as `<head> (stacked on {{project:tracker.issue_prefix}}YYY PR #n)`. In every other case the base is `{{project:ci.base_branch}}`. A missing relation or PR state counts as no stacking.

A caller that bases its work only after this bootstrap (`epic-task-implementer`, whose Starting point checks out `{{project:ci.base_branch}}` before it and which stacks on the blocker's branch after it) ignores the `**Base**:` and `**Push target**:` lines and passes its own base and push target to `deliver-pr` › Inputs. The interactive leader passes these lines.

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
3. Create the branch with the derived name from current HEAD — **NEVER switch to {{project:ci.main_branch}} or any other branch first**:
```bash
git checkout -b {branch-name}
```

### Step 5: Present Bootstrap Summary

Present the gathered context and suggest next steps:

```markdown
## Bootstrap Complete: {{{project:tracker.issue_prefix}}XXX}

**Task**: {title}
**Type**: {Epic | Task}
**Epic run**: {`--all` (independent subtasks) | sibling blockers (legacy) | n/a}
**Parent epic**: {{{project:tracker.issue_prefix}}YYY, status | none}
**Status**: Updated to {{project:tracker.states.in_progress}}
**Environment**: {ENV}
**Branch**: {branch-name}
**Delivery**: {automatic | none (--no-pr)}
**Base**: {{{project:ci.base_branch}} | <blocker head branch> (stacked on {{project:tracker.issue_prefix}}YYY PR #n)}
**Push target**: {<claude/* branch> | <task branch>}
**Doubts**: {every Doubt recorded during bootstrap (e.g. an ambiguous environment), or None}
**OpenSpec**: {change-name or "None found"}
**Scope**: {full | section N | N/A}
```

Leader Protocol step 5 carries the `**Doubts**:` line into the plan's Doubts.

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

- **OpenSpec found (section-level)**: "OpenSpec change `{change-name}` found, scoped to section {N}. Ready to proceed with implementation — start the Orchestration Protocol from step 3.6 (Explore before planning), reading ONLY section {N} of `openspec/changes/{change-name}/tasks.md`."

- **OpenSpec found (full scope)**: "OpenSpec change `{change-name}` found with full scope. Ready to proceed with implementation — start the Orchestration Protocol from step 3.6 (Explore before planning), reading all sections of `openspec/changes/{change-name}/tasks.md`."

If Type is **Epic** (reached only with `--all` on an independent epic, or on an epic with a sibling blocker, with or without `--all`; an independent epic without `--all` stopped at the Subtask Listing of Step 1.5), append: "Epic mode — the Orchestration Protocol implements the children back to back with no per-child pauses: build the child queue (Protocol step 3.5), explore before planning (Protocol step 3.6), implement every child, then run verification and a SINGLE review for the whole block. One commit per child is created at the end: without `--no-pr` right after the final result, as part of the automatic delivery (Protocol steps 11 and 13), with no order awaited; with `--no-pr` only when the user explicitly asks to commit, and no push, pull request, archive or {{project:tracker.name}} {{project:tracker.states.in_review}} move follows."

- **No OpenSpec found**: "No OpenSpec reference found in the task description. Ready to proceed with implementation — start the Orchestration Protocol from step 3.6, planning from the issue description. Step 3.6's "Never skipped: the design's facts against HEAD" bullet does not apply (no change to verify); its "Never skipped: reuse check" bullet still applies when a task taken from the issue description creates a new symbol; and step 7.4 checks the main specs after implementation."

**Bootstrap complete. Continuing as leader.**
