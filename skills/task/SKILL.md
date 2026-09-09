---
name: task
description: >
  Bootstrap pipeline for Linear tasks. Reads the task, detects environment, resolves OpenSpec reference,
  creates git branch, and returns context to the current leader session for orchestration.
  Trigger: When user says "/task <FLUX-XXX>" or asks to implement a Linear task.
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

### Step 1.6: Reflect "In Progress" in the Notion roadmap (best-effort)

Right after the Linear In Progress transition above, mirror the same state into the Notion "Project Planning" roadmap. This whole step is **best-effort and non-blocking**: on any failure, ambiguity, or MCP error, skip it and continue the bootstrap — never abort.

This step must be **IDEMPOTENT** and must **fire regardless of whether the Linear write in Step 1 actually changed anything**. Step 1 is a no-op when the issue is already In Progress (e.g. an upstream caller moved it there before invoking this skill), but the Notion write below must still run and ensure the row reads `En progreso`.

1. **Extract the Notion ID** from the Linear issue title using the anchored regex `\(([A-Z]{2,4}-\d{1,3})\)\s*$` (e.g., `Client card on the asset detail page (EQP-5)` → `EQP-5`). If there is **no match**, the issue is not on the roadmap board (bug, chore, DevOps) — **skip silently**: no log, no notification. This is the normal majority case.

2. **Resolve the row with a single read** via `mcp__notion__notion-query-data-sources`, binding the extracted ID:

   ```sql
   SELECT url, "Back", "Front" FROM "collection://31f55485-1fda-81f8-b9bf-000ba3be5f81" WHERE "userDefined:ID" = ?
   ```

   If it returns **zero rows** (possible typo or removed row), skip — you may note it internally, but do NOT notify or fail.

3. **Never-regress guard**: never lower a status. If the returned `Back` or `Front` is already `Listo` or `Pendiente release`, do NOT set that property back to `En progreso`. Only advance a property that is at `Sin empezar` or `En progreso`.

4. Otherwise call `mcp__notion__notion-update-page` with `command: update_properties` on that row's page id (derived from the returned `url`), setting `Back` = `En progreso` and `Front` = `En progreso`. Set nothing else — never touch `Entorno`, `Deploy`, or any other property.

5. **Non-blocking**: any Notion/MCP error is swallowed and the bootstrap continues to Step 2.

### Step 2: Detect Environment

1. Check Linear task labels for: `backend`, `web`, `mobile`, `shared`
2. If no label, check description for keywords (e.g., "API endpoint" → backend, "component" → web/mobile, "domain model" → shared)
3. If multi-environment (description mentions multiple areas): detect all affected environments
4. If ambiguous, ask the user: "Which environment? [backend/web/mobile/shared]"

### Step 3: Detect OpenSpec Reference and Scope

Check if the task description contains an `## OpenSpec` reference:
- **Section-level**: `` `openspec/changes/{change_name}/tasks.md` — Section N ``
- **Change-level**: `` `openspec/changes/{change_name}/` ``

Record what was found (change name, scope) for the bootstrap summary.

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
3. **Ask the user for approval** of the proposed branch name before creating it
4. Create from current HEAD — **NEVER switch to main or any other branch first**:
```bash
git checkout -b {approved-branch-name}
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
**OpenSpec**: {change-name or "None found"}
**Scope**: {full | section N | N/A}
```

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

If Type is **Epic**, append: "Epic mode — the Orchestration Protocol implements the children back to back with no per-child pauses: build the child queue (Protocol step 3.5), explore before planning (Protocol step 3.6), implement every child, then run verification and a SINGLE review for the whole block. Nothing is committed during the flow — when the user explicitly asks to commit, one commit per child is created at the end."

- **No OpenSpec found**: "No OpenSpec reference found in the task description. Use `/openspec-explore` to investigate the codebase, then `/openspec-propose` to create change artifacts before implementing."

**Bootstrap complete. Continuing as leader.**
