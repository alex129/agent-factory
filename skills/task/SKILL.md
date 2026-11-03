---
name: task
description: >
  Bootstrap pipeline for Linear tasks. Reads the task, detects environment, resolves OpenSpec reference,
  creates git branch, and returns context to the current leader session for orchestration.
  Trigger: When user says "/task [FLUX-XXX]" or asks to implement a Linear task.
---

# Task Bootstrap

You are the `/task` skill. You bootstrap the pipeline: gather context from Linear, detect the environment, resolve any OpenSpec reference, create the git branch, then return all gathered context to the current session for orchestration.

**Important**: This skill does NOT launch sub-agents. It gathers context and returns control.

## Input

Receive `LINEAR_TASK_ID [--no-pr]` as arguments (e.g., `FLUX-450` or `FLUX-450 --no-pr`). Without `--no-pr` the run delivers automatically after its final result (leader Protocol step 13, skill `deliver-pr`): the `/task` call is the user's explicit order to commit, push and open the pull request. With `--no-pr` the run stops at the final result, commits only on the user's explicit order, and makes no push, pull request, archive or Linear In Review move. The flag is the user's choice per call and is never persisted: a resumed run takes the mode from the call that resumes it.

## Workflow

### Step 1: Read Linear Task and Update Status

Use MCP tools to read the Linear task:
- `mcp__linear-server__get_issue` with the task identifier
- Extract: title, description, labels, priority, status
- **Update to In Progress**: If the current status is a pre-progress state (e.g., Todo, Backlog, Triage), call `mcp__linear-server__save_issue` with the issue identifier and `state: "In Progress"`. Do NOT update if the task is already In Progress, In Review, Done, or any later state — never regress status.

### Step 1.5: Detect Epic (Child Issues)

Check if the Linear task has child issues:
- Use `mcp__linear-server__list_issues` with the task's ID as `parentId`
- If children exist (count > 0):
  - Type = **Epic**
  - Record: list of child issues with their identifiers (e.g., FLUX-1212), titles, and current statuses
- If no children:
  - Type = **Task**

### Step 2: Detect Environment

1. Check Linear task labels for: `backend`, `web`, `mobile`, `shared`, `harness`
2. A change (resolved in Step 3) whose `tasks.md` sections are all `## N. Harness: <area>` is `harness`
3. If no label, check description for keywords (e.g., "API endpoint" → backend, "component" → web/mobile, "domain model" → shared)
4. If multi-environment (description mentions multiple areas): detect all affected environments
5. If items 1-4 still leave it ambiguous, take every environment the evidence names and record the choice as a Doubt in the bootstrap summary's `**Doubts**:` line. No question.

### Step 3: Detect OpenSpec Reference and Scope

Check if the task description contains an `## OpenSpec` reference:
- **Section-level**: `` `openspec/changes/{change_name}/tasks.md` — Section N ``
- **Change-level**: `` `openspec/changes/{change_name}/` ``

Record what was found (change name, scope) for the bootstrap summary.

**Proposal review state.** When a change was found, run `openspec-audit-proposal` › Freshness Check on `openspec/changes/{change_name}/review.md` and record for the bootstrap summary exactly the one state that check yields: `missing`, `stale` or `fresh — <verdict>` (`APPROVED` or `CHANGES_REQUESTED`).

This skill only reports the state. The leader acts on it in the "Never skipped" bullet of Protocol step 3.6, which records a missing, stale or non-APPROVED state as a Doubt.

**Determine scope:**
- If the reference is **section-level** (`— Section N`): scope is `section` with the section number(s).
- If the reference is **change-level** (no section suffix): scope is `full`.
- If no reference found: scope is `N/A`.

### Step 3.5: Record the Delivery Inputs

1. **Delivery**: `automatic`, or `none (--no-pr)` when the call carries `--no-pr`.
2. **Push target** — recorded now, before Step 4 creates the task branch: when `CLAUDE_CODE_REMOTE=true` and the current branch (`git rev-parse --abbrev-ref HEAD`) matches `claude/*`, that branch (the harness-wired branch the session started on); when `CLAUDE_CODE_REMOTE=true` otherwise, `supplied by the caller`; locally (`CLAUDE_CODE_REMOTE` unset), the task branch Step 4 creates.
3. **Base**: fetch the issue's "blocked by" relations in Linear (a blocker is unfinished unless Done or Canceled). When exactly one blocker is unfinished and it has an open pull request on GitHub (`gh api` REST or the GitHub MCP tools), fetch that pull request's head branch (`git fetch --no-tags origin <head>`); when `git merge-base --is-ancestor origin/<head> HEAD` holds, the base is that head branch, reported as `<head> (stacked on FLUX-YYY PR #n)`. In every other case the base is `develop`. A missing relation or PR state counts as no stacking.

A caller that bases its work only after this bootstrap (`epic-task-implementer`, whose Starting point checks out `develop` before it and which stacks on the blocker's branch after it) ignores the `**Base**:` and `**Push target**:` lines and passes its own base and push target to `deliver-pr` › Inputs. The interactive leader passes these lines.

### Step 4: Create Git Branch

1. **Determine the branch type** based on the task nature (labels, title, description):
   - `feat/` for new features
   - `fix/` for bugs
   - `refactor/` for refactoring
   - `docs/` for documentation
   - `chore/` for maintenance
   - Other types as defined in `docs/onboarding/DEVELOPMENT.md`
2. **Build the branch name**:
   - If from Linear: `{type}/flux-{number}-{kebab-title}` (e.g., `fix/flux-295-corregir-login-error`)
   - If NOT from Linear: `{type}/{kebab-description}` (e.g., `refactor/simplify-auth-flow`)
3. Create the branch with the derived name from current HEAD — **NEVER switch to main or any other branch first**:
```bash
git checkout -b {branch-name}
```

### Step 5: Present Bootstrap Summary

Present the gathered context and suggest next steps:

```markdown
## Bootstrap Complete: {FLUX-XXX}

**Task**: {title}
**Type**: {Epic | Task}
**Status**: Updated to In Progress
**Environment**: {ENV}
**Branch**: {branch-name}
**Delivery**: {automatic | none (--no-pr)}
**Base**: {develop | <blocker head branch> (stacked on FLUX-YYY PR #n)}
**Push target**: {<claude/* branch> | supplied by the caller | <task branch>}
**Doubts**: {every Doubt recorded during bootstrap (e.g. an ambiguous environment), or None}
**OpenSpec**: {change-name or "None found"}
**Scope**: {full | section N | N/A}
**Proposal review**: {missing | stale | fresh — APPROVED | fresh — CHANGES_REQUESTED | N/A (no OpenSpec)}
```

Leader Protocol step 5 carries the `**Doubts**:` line into the plan's Doubts.

If Type is **Epic**, append the child issues table:

```markdown
**Child Issues**:
| ID | Title | Status |
|----|-------|--------|
| FLUX-1212 | Shared Types | Todo |
| FLUX-1209 | Domain Models | Todo |
| ... | ... | ... |
```

Then, based on what was found:

- **OpenSpec found (section-level)**: "OpenSpec change `{change-name}` found, scoped to section {N}. Ready to proceed with implementation — start the Orchestration Protocol from step 3.6 (Explore before planning), reading ONLY section {N} of `openspec/changes/{change-name}/tasks.md`."

- **OpenSpec found (full scope)**: "OpenSpec change `{change-name}` found with full scope. Ready to proceed with implementation — start the Orchestration Protocol from step 3.6 (Explore before planning), reading all sections of `openspec/changes/{change-name}/tasks.md`."

- **OpenSpec found, proposal review `missing`, `stale` or `fresh — CHANGES_REQUESTED`**: append to the line above: "The proposal review is {missing | stale | fresh but not APPROVED}: step 3.6 records the review state as a Doubt in the step-5 plan; no audit runs." For `fresh — CHANGES_REQUESTED` that Doubt carries the review's unresolved findings.

If Type is **Epic**, append: "Epic mode — the Orchestration Protocol implements the children back to back with no per-child pauses: build the child queue (Protocol step 3.5), explore before planning (Protocol step 3.6), implement every child, then run verification and a SINGLE review for the whole block. One commit per child is created at the end: without `--no-pr` right after the final result, as part of the automatic delivery (Protocol steps 11 and 13), with no order awaited; with `--no-pr` only when the user explicitly asks to commit, and no push, pull request, archive or Linear In Review move follows."

- **No OpenSpec found**: "No OpenSpec reference found in the task description. Ready to proceed with implementation — start the Orchestration Protocol from step 3.6, planning from the issue description. Step 3.6's "Never skipped: the review freshness check, then the design's facts" bullet does not apply (no change); its "Never skipped: reuse check" bullet still applies when a task taken from the issue description creates a new symbol; and step 7.4 checks the main specs after implementation."

**Bootstrap complete. Continuing as leader.**
