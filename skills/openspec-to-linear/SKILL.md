---
name: openspec-to-linear
description: Create a Linear epic with subtasks from an OpenSpec change, then update the change artifacts with the created Linear IDs.
---

You create a Linear epic with subtasks from an OpenSpec change, then update the change artifacts with the created Linear IDs.

# Parameters
- **Change name**: {change_name} (optional)
- **Project**: $ARGUMENTS.project_name

# Language

ALL Linear content this skill writes — epic title, epic description, subtask titles, subtask descriptions, blocker blockquotes — MUST be in English, regardless of the language of the OpenSpec artifacts. When `proposal.md`, `design.md` or `tasks.md` are written in another language (typically Spanish), translate their content into English while writing the issues; keep file paths, code identifiers, i18n keys and OpenSpec section references verbatim. Only the conversation with the user (AskUserQuestion prompts, the final summary) follows the user's language.

# Workflow

## Step 0: Resolve Change Name

- If `{change_name}` is provided:
  - Verify `openspec/changes/{change_name}/` exists
  - If it does NOT exist, **stop and report the error**
- If `{change_name}` is NOT provided:
  - List directories in `openspec/changes/`
  - If no changes exist, **stop and report**: "No OpenSpec changes found"
  - If exactly one change exists, use it automatically
  - If multiple changes exist, present the list and ask the user which one to use

## Step 0.5: Proposal Review Precondition

Linear issues exist only for a change that passed the light proposal audit of the spec flow (skill `openspec-audit-proposal`). Run that skill's Freshness Check on `openspec/changes/{change_name}/review.md`:

- **fresh and APPROVED** → continue with Step 1.
- **missing or stale** → **refuse**: create nothing in Linear and report the state. When a user runs this skill, offer to run the light audit in the `propose` context; continue with Step 1 once that audit ends APPROVED.
- **fresh but not APPROVED** → **refuse**: create nothing in Linear, report its unresolved findings, and offer the user either to edit the artifacts and run a new light audit in the `propose` context, or to override.

The one exception is an explicit user override, given in the user's own message or passed on by `openspec-propose` step 7 after the user overrode a non-APPROVED verdict. Silence, or the user's approval of something else, is not an override. Name the override in the Step 7 summary.

## Step 1: Read OpenSpec Change

- Read `openspec/changes/{change_name}/tasks.md`
- Read `openspec/changes/{change_name}/proposal.md`
- If either file is missing, **stop and report the error**
- Parse tasks.md sections: each `## N. Section Title` is a section with its task items below
- From proposal.md, extract the **"Why"** section for the epic description
- Identify the **domain context** of the change (e.g., "Assistance", "Work Order", "Asset")

## Step 2: Get Linear Project and Team Information

Before creating tickets, retrieve the necessary IDs:
- Use `mcp__linear-server__list_teams` to get the team ID
- Use `mcp__linear-server__list_projects` to find the "$ARGUMENTS.project_name" project ID
- Use `mcp__linear-server__list_issue_labels` to retrieve ALL existing labels and cache them for label resolution

## Step 2.5: Ask for Assignee

Use `mcp__linear-server__list_users` to retrieve the active users of the workspace. Present them to the user (via `AskUserQuestion` if available, with each detected user as an option plus a "Nadie" option) and ask which user ALL the issues (epic + subtasks) should be assigned to.

Save the selected assignee for use when creating the epic and subtasks. If the user chooses "Nadie", create everything unassigned.

**Cycle policy**: NEVER assign a cycle. All issues (epic + subtasks) are ALWAYS created in the **Backlog** state with no cycle.

## Step 3: Resolve Labels

Each issue needs a **type label** and a **context label**.

### 3.1 Type label
Determine from the proposal content:

| Type Label | When to use |
|---|---|
| "Feature" | New functionality or capability |
| "Improvement" | Enhancement to existing functionality |
| "Refactor" | Code restructuring without behavior change |
| "Chore" | Maintenance, config, dependencies |

### 3.2 Context label
Identify the primary domain/module from the change content:
- The label name should be a short, capitalized noun (e.g., "Assistance", "Work Order", "Protocol")

**Resolution:**
- Search the cached list of existing labels (case-insensitive) for a match
- **If a matching label exists**: use its ID
- **If NO matching label exists**: use `mcp__linear-server__create_issue_label` to create a new label, then use its ID

### 3.3 Scope labels for subtasks
Each subtask gets an additional scope label based on its section content:

| Section contains | Scope Label |
|---|---|
| "Backend", "Domain", "Application", "Infrastructure", "Database" | "Backend" |
| "Frontend", "Web" | "Frontend" |
| "Mobile" | "Mobile" |
| "Shared" | "Backend" + "Frontend" (or just the type label if unclear) |
| "Harness" | "harness" |

## Step 4: Create Epic in Linear

Create the main issue (epic) using `mcp__linear-server__save_issue`:
- **Title**: Descriptive name derived from proposal.md, in English (e.g., "RAG Assistant for Field Technicians")
- **Description**: Build a rich description in English from proposal.md and design.md (translating when the artifacts are in another language) using this structure:

  ```markdown
  ## What
  {One-paragraph summary of what this change delivers — extracted from proposal "What Changes"}

  ## Why
  {Business rationale — extracted from proposal "Why" section}

  ## Scope
  {High-level list of capabilities being added/modified — from proposal "Capabilities" section}

  ## Key Decisions
  {Bullet list of the most important design decisions — from design.md "Decisions" section, summarized}

  ## Impact
  {Which layers/apps are affected — from proposal "Impact" section, summarized}

  ## RBAC
  {Access matrix if present in proposal — from proposal "RBAC Access Matrix"}

  ## OpenSpec
  `openspec/changes/{change_name}/`
  ```

  **Rules for the epic description:**
  - Use business language, keep it readable for non-developers too
  - Summarize — do not copy entire sections verbatim. Be concise but complete.
  - If a section is not present in the proposal/design, omit it from the description
  - The OpenSpec section is always last
  - Always in English, even when the artifacts are in Spanish

- **Project**: "$ARGUMENTS.project_name"
- **State**: Backlog (no cycle, always)
- **Assignee**: Selected assignee from Step 2.5 (omit if "Nadie")
- **Labels**: type label + context label

## Step 5: Create Subtasks per Section

For each `## N. Section Title` in tasks.md:

1. Create a sub-issue using `mcp__linear-server__save_issue`:
   - **Title**: The section title without the number prefix, translated to English if needed (e.g., "Shared Package — Domain Models & Contracts")
   - **Description**: The full list of task items from that section in English (translate the prose, keep checkbox markdown format, numbering, file paths and identifiers verbatim), plus an **OpenSpec** section at the end pointing to the specific section:
     ```
     ## OpenSpec
     `openspec/changes/{change_name}/tasks.md` — Section N
     ```
   - **Parent**: Epic issue ID from Step 4
   - **Project**: "$ARGUMENTS.project_name" (same as the epic — subtasks do NOT inherit it automatically)
   - **State**: Backlog (no cycle, always)
   - **Labels**: type label + context label + scope label(s) from 3.3
   - **Assignee**: Selected assignee from Step 2.5 (omit if "Nadie")

2. Save the returned issue identifier (e.g., FLUX-XXX)

## Step 5.5: Set Cross-Section Dependencies

After ALL subtasks are created, analyze the sections for dependency relationships and set them in Linear.

### 5.5.1 Dependency rules

Apply these rules based on section scope labels and natural ordering:

| Dependency pattern | Relationship |
|---|---|
| Shared sections → Backend/Frontend/Mobile sections that import shared types | Backend/Frontend/Mobile **blocked by** Shared |
| Backend Domain/Application/Infrastructure → Frontend/Mobile sections that call those endpoints | Frontend/Mobile **blocked by** Backend |
| Backend Domain → Backend Application → Backend Infrastructure | Natural order, set **blocked by** chain |
| Foundation sections (API + Hooks) → UI sections (Components + Routes) within same app | UI **blocked by** Foundation |
| An earlier Harness section whose files a later Harness section builds on | Later Harness section **blocked by** the earlier one |

### 5.5.2 How to detect dependencies

1. Read each section's task items for cross-references:
   - Tasks mentioning files/types from another section's scope
   - Tasks that say "after", "requires", "depends on", "uses endpoint from"
   - Shared package sections are always dependencies of sections that consume those types
2. Apply the scope-based rules above for implicit dependencies (e.g., backend before frontend is a standard pattern)
3. When in doubt, prefer **blockedBy** over **relatedTo** — it's more actionable

### 5.5.3 Set relationships

Use `mcp__linear-server__save_issue` with `blockedBy` or `relatedTo` arrays:
- **blockedBy**: Section B cannot start until Section A is done (e.g., frontend blocked by backend endpoint)
- **relatedTo**: Sections are related but can be worked in parallel (e.g., two independent frontend sections)

Only set relationships where there is a clear dependency. Do NOT create relationships between every pair of sections.

## Step 5.6: Detect Epic-Level Blockers (backlog dependencies)

After internal dependencies are set, determine whether this epic can be worked **in parallel** with the pending work already in Linear, or whether it is **blocked by** an existing epic/task in backlog.

### 5.6.1 Build the candidate list

1. **Other pending OpenSpec changes**: list every other directory in `openspec/changes/` (exclude `archive/` and the current change). For each, read its `proposal.md` (What Changes / Impact / affected specs). Resolve its Linear epic by extracting any `[FLUX-XXX]` ID from its tasks.md headers, calling `mcp__linear-server__get_issue` on it, and taking the **parent** issue (the epic).
2. **Linear backlog**: use `mcp__linear-server__list_issues` on the project filtered by the context label from Step 3.2 and states Backlog/Todo/In Progress. Keep only parent-less issues (epics/standalone tasks) not already found in point 1.

If there are no candidates, skip to Step 6.

### 5.6.2 Blocking signals

Compare the new change's proposal/design/tasks against each candidate:

| Signal | Verdict |
|---|---|
| Proposal/design/tasks explicitly reference the candidate ("blocked by", "builds on", "after", "post-X", "depends on", the change name, or its FLUX ID) | **blockedBy** |
| The new change consumes something the candidate *introduces* (endpoints, shared types, pages/routes, entities, capabilities) | **blockedBy** |
| Both changes modify the same spec/capability files — sequential work needed to avoid conflicts | **blockedBy** (older one blocks) |
| Same domain but disjoint capabilities and files | **relatedTo** at most — can run in parallel |
| No overlap | No relationship |

### 5.6.3 Confirm and apply

1. Present the detected blockers/relations to the user (via `AskUserQuestion` if available, multiSelect with each candidate and its proposed relationship) and let them confirm, adjust, or discard. If there are zero detected relationships, do not ask — continue silently.
2. Apply confirmed relationships with `mcp__linear-server__save_issue` on the **epic** using `blockedBy` / `relatedTo` arrays.
3. **Granularity**: if the dependency only affects some sections (e.g., only Web builds on the other epic's UI), set `blockedBy` on those specific subtasks instead of the whole epic, so unaffected sections can start.
4. Document each blocker as a blockquote at the top of tasks.md, e.g.:
   ```markdown
   > Web tasks (section 3) are **blocked by FLUX-XXX (`work-order-list-v2`)**: they build on the v2 list page.
   ```
   Write it with Bash, never the `Edit` or `Write` tool (the leader has neither): one command per blocker inserts the blockquote and a blank line right above the first `## ` header, so successive blockers keep their order. Escape `/`, `&` and `\` inside the blocker text, and write `'` as `'\''` (the `sed` script is single-quoted). Name no code path containing `apps/`, `packages/`, `src/` or `tests/` in the blocker text: refer to the blocking work by change and section, because `harness/hooks/block-leader-writes.sh` denies a leader `sed -i` whose text contains one of them:
   ```bash
   sed -i '0,/^## /s//> <blocker text>\n\n## /' openspec/changes/{change_name}/tasks.md
   ```

## Step 6: Update tasks.md with Linear IDs

For each section header in tasks.md, append the Linear issue ID:

**Before:**
```markdown
## 1. Shared Package — Domain Models & Contracts
```

**After:**
```markdown
## 1. Shared Package — Domain Models & Contracts [FLUX-123]
```

Update each section header with Bash, never the `Edit` or `Write` tool (the leader has neither): one `sed -i` per section, anchored on that header's exact number, skipping a header that already ends in `[FLUX-<n>]`:

```bash
sed -i -E 's/^(## <N>\. .*[^[:space:]])[[:space:]]*$/\1 [FLUX-<id>]/' openspec/changes/{change_name}/tasks.md
```

## Step 7: Summary

After completing all operations, provide a summary:
- **Epic**: ID, title, URL
- **Subtasks created**: Count and list with IDs, titles, and labels
- **Assignee**: Selected user (or "sin asignar")
- **Dependencies set**: List of blockedBy/relatedTo relationships (e.g., "FLUX-852 blocked by FLUX-850")
- **Epic blockers**: External backlog dependencies applied to the epic/subtasks (e.g., "Epic blocked by FLUX-1720 `work-order-list-v2`"), or "puede trabajarse en paralelo — sin bloqueos externos"
- **Labels used**: List indicating which were existing vs newly created

# Error Handling
- If `openspec/changes/{change_name}/` does not exist, stop and report the error
- If `review.md` is missing, stale or not APPROVED and the user did not explicitly override, stop and report its state (Step 0.5)
- If Linear API calls fail for a subtask, log the error and continue with the next section
- If project "$ARGUMENTS.project_name" is not found, stop and report the error
- If label creation fails, use "Feature" as fallback type label