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

Receive a `LINEAR_TASK_ID` (e.g., `FLUX-450`) as argument.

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

If Type is **Epic**, append: "Epic mode — the Orchestration Protocol implements the children back to back with no per-child pauses: build the child queue (Protocol step 3.5), explore before planning (Protocol step 3.6), implement every child, then run verification and a SINGLE review for the whole block. Nothing is committed during the flow — when the user explicitly asks to commit, one commit per child is created at the end."

- **No OpenSpec found**: "No OpenSpec reference found in the task description. Ready to proceed with implementation — start the Orchestration Protocol from step 3.6, planning from the issue description. Step 3.6's "Never skipped: the review freshness check, then the design's facts" bullet does not apply (no change); its "Never skipped: reuse check" bullet still applies when a task taken from the issue description creates a new symbol; and step 7.4 checks the main specs after implementation."

**Bootstrap complete. Continuing as leader.**
