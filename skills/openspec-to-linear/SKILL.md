---
name: openspec-to-linear
description: Create the {{project:tracker.name}} issues of an OpenSpec change — one standalone issue for a one-section change, or an epic with one independent subtask per section — then update the change artifacts with the created {{project:tracker.name}} IDs.
---

You create the {{project:tracker.name}} issues of an OpenSpec change — one standalone issue when its `tasks.md` has one section, or an epic with one subtask per section when it has two to four — then update the change artifacts with the created {{project:tracker.name}} IDs. In a group-shape change every section is an independent group (the `tasks` rules of `openspec/config.yaml`), so no issue of the change is `blockedBy` another issue of the same change: every issue can be launched at once. A legacy change (Step 5) keeps the environment-order `blockedBy` of Step 5.5 between its sibling subtasks.

# Parameters
- **Change name**: {change_name} (optional)
- **Project**: $ARGUMENTS.project_name

# Language

ALL {{project:tracker.name}} content this skill writes — issue, epic and subtask titles and descriptions, blocker blockquotes — MUST be in English, regardless of the language of the OpenSpec artifacts. When `proposal.md`, `design.md` or `tasks.md` are written in another language (typically {{project:reports.language_name}}), translate their content into English while writing the issues; keep file paths, code identifiers, i18n keys and OpenSpec section references verbatim. Only the conversation with the user (AskUserQuestion prompts, the final summary) follows the user's language.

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

{{project:tracker.name}} issues exist only for a change that passed the light proposal audit of the spec flow (skill `openspec-audit-proposal`). Run that skill's Freshness Check on `openspec/changes/{change_name}/review.md`:

- **fresh and APPROVED** → continue with Step 1.
- **missing or stale** → **refuse**: create nothing in {{project:tracker.name}} and report the state. When a user runs this skill, offer to run the light audit in the `propose` context; continue with Step 1 once that audit ends APPROVED.
- **fresh but not APPROVED** → **refuse**: create nothing in {{project:tracker.name}}, report its unresolved findings, and offer the user either to edit the artifacts and run a new light audit in the `propose` context, or to override.

The one exception is an explicit user override, given in the user's own message or passed on by `openspec-propose` step 7 after the user overrode a non-APPROVED verdict. Silence, or the user's approval of something else, is not an override. Name the override in the Step 7 summary.

## Step 1: Read OpenSpec Change

- Read `openspec/changes/{change_name}/tasks.md`
- Read `openspec/changes/{change_name}/proposal.md`
- If either file is missing, **stop and report the error**
- Parse tasks.md sections: each `## N. Section Title` is a section with its task items below
- Count the sections: one section takes the standalone-issue breakdown of Step 3.5; two or more sections (at most four in the group shape; a legacy change may have more) take the epic breakdown of Steps 4 and 5
- From proposal.md, extract only the **"Why"** section, for the epic description (or the standalone issue's description). No other proposal or design section is copied into {{project:tracker.name}}: the issues point to the change instead
- Identify the **domain context** of the change (e.g., "Billing", "Orders", "Inventory")

## Step 2: Get {{project:tracker.name}} Project and Team Information

Before creating tickets, retrieve the necessary IDs:
- Use `mcp__{{project:tracker.connector}}__list_teams` to get the team ID
- Use `mcp__{{project:tracker.connector}}__list_projects` to find the "$ARGUMENTS.project_name" project ID
- Use `mcp__{{project:tracker.connector}}__list_issue_labels` to retrieve ALL existing labels and cache them for label resolution

## Step 2.5: Ask for Assignee

Use `mcp__{{project:tracker.connector}}__list_users` to retrieve the active users of the workspace. Present them to the user (via `AskUserQuestion` if available, with each detected user as an option plus a "Nadie" option) and ask which user ALL the issues (the standalone issue, or the epic and its subtasks) should be assigned to.

Save the selected assignee for use when creating the issues. If the user chooses "Nadie", create everything unassigned.

**Cycle policy**: NEVER assign a cycle. All issues (standalone issue, epic and subtasks) are ALWAYS created in the **{{project:tracker.states.backlog}}** state with no cycle.

## Step 3: Resolve Labels

Each issue needs a **type label** and a **context label**.

### 3.1 Type label
Determine from the proposal content:

| Type Label | When to use |
|---|---|
| "{{project:tracker.labels.feature}}" | New functionality or capability |
| "{{project:tracker.labels.improvement}}" | Enhancement to existing functionality |
| "{{project:tracker.labels.refactor}}" | Code restructuring without behavior change |
| "{{project:tracker.labels.chore}}" | Maintenance, config, dependencies |

### 3.2 Context label
Identify the primary domain/module from the change content:
- The label name should be a short, capitalized noun (e.g., "Billing", "Orders", "Inventory")

**Resolution:**
- Search the cached list of existing labels (case-insensitive) for a match
- **If a matching label exists**: use its ID
- **If NO matching label exists**: use `mcp__{{project:tracker.connector}}__create_issue_label` to create a new label, then use its ID

### 3.3 Scope labels per section
A section's issue (the standalone issue or its subtask) carries the scope labels of every environment the section touches, whether a task names one of its paths or names the environment itself: the label(s) of each environment's row below, once each; a `## N. Harness: <area>` section and a legacy section named after one environment (`## N. Backend`) take the row of their name.

{{project-block:tracker-scope-labels}}

## Step 3.5: One Section — Standalone Issue

When `tasks.md` has exactly one section, create no epic and no subtask. Create one issue using `mcp__{{project:tracker.connector}}__save_issue`:
- **Title**: Descriptive name derived from proposal.md, in English (e.g., "Bulk Order Export")
- **Description**: A pointer to the plan, not a copy of it, in English, with exactly these three parts:

  ```
  ## Why
  {2–4 sentences of business rationale, summarized from the proposal "Why" section}

  {1–3 sentence summary of what the section delivers}

  ## OpenSpec
  `openspec/changes/{change_name}/tasks.md` — Section 1
  ```

  Never copy the section's task items or checkboxes: the `task` skill resolves the change and Section 1 from the OpenSpec section.
- **Project**: "$ARGUMENTS.project_name"
- **State**: {{project:tracker.states.backlog}} (no cycle, always)
- **Assignee**: Selected assignee from Step 2.5 (omit if "Nadie")
- **Labels**: type label + context label + scope label(s) from 3.3

Save the returned identifier, skip Steps 4 and 5, and continue with Step 5.6. In Steps 5.6 to 7, the standalone issue takes the place of the epic and of its only subtask.

## Step 4: Create Epic in {{project:tracker.name}}

Only when `tasks.md` has two or more sections. Create the main issue (epic) using `mcp__{{project:tracker.connector}}__save_issue`:
- **Title**: Descriptive name derived from proposal.md, in English (e.g., "Bulk Order Export")
- **Description**: A pointer to the plan, not a copy of it, in English (translating when the proposal is in another language), with exactly these two sections:

  ```markdown
  ## Why
  {2–4 sentences of business rationale, summarized from the proposal "Why" section}

  ## OpenSpec
  `openspec/changes/{change_name}/`
  ```

  **Rules for the epic description:**
  - The Why is 2–4 sentences in business language, readable for non-developers too; summarize it, never copy the section verbatim
  - Add no other section: what the change delivers, its capabilities, decisions, impact and access matrix live in the change folder the OpenSpec section names
  - The OpenSpec section is always last

- **Project**: "$ARGUMENTS.project_name"
- **State**: {{project:tracker.states.backlog}} (no cycle, always)
- **Assignee**: Selected assignee from Step 2.5 (omit if "Nadie")
- **Labels**: type label + context label

## Step 5: Create Subtasks per Section

For each `## N. Section Title` in tasks.md:

1. Create a sub-issue using `mcp__{{project:tracker.connector}}__save_issue`:
   - **Title**: The section title without the number prefix, translated to English if needed (e.g., "Export orders as CSV")
   - **Description**: A 1–3 sentence English summary of what the section delivers, followed by an **OpenSpec** section pointing to the specific section:
     ```
     ## OpenSpec
     `openspec/changes/{change_name}/tasks.md` — Section N
     ```
     Never copy the section's task items or checkboxes: the implementer and the `task` skill read them from `tasks.md` through the OpenSpec section.
   - **Parent**: Epic issue ID from Step 4
   - **Project**: "$ARGUMENTS.project_name" (same as the epic — subtasks do NOT inherit it automatically)
   - **State**: {{project:tracker.states.backlog}} (no cycle, always)
   - **Labels**: type label + context label + scope label(s) from 3.3
   - **Assignee**: Selected assignee from Step 2.5 (omit if "Nadie")

2. Save the returned issue identifier (e.g., {{project:tracker.issue_prefix}}XXX)

The change's shape decides the sibling relationships. A legacy change is one whose `.openspec.yaml` `created` date is before `{{project:openspec.group_shape_since}}` (no section header carries a `[{{project:tracker.issue_prefix}}<n>]` tag before this breakdown): it runs Step 5.5 and keeps the environment-order `blockedBy` between its sibling subtasks, so `/task <epic>` keeps its Epic mode for it. A group-shape change (every other change) skips Step 5.5 and sets no `blockedBy` between sibling subtasks: its sections are independent groups and every subtask can be launched at once; a section that seems to need another one is a defect of `tasks.md` (the proposal audit's Slicing check), never a reason to chain subtasks. Existing issues of a change already broken down are never migrated.

## Step 5.5: Set Cross-Section Dependencies (legacy change only)

Only for a legacy change (Step 5); a group-shape change skips this step. After ALL subtasks are created, analyze the sections for dependency relationships and set them in {{project:tracker.name}}.

### 5.5.1 Dependency rules

Apply these rules based on section scope labels and natural ordering:

| Dependency pattern | Relationship |
|---|---|
| Sections of an environment earlier in the environment order of the `tasks` rules of `openspec/config.yaml` → sections of a later environment that consume what they introduce (types, endpoints) | The later **blocked by** the earlier |
| Within one environment: its domain sections → its application sections → its infrastructure sections | Natural order, set **blocked by** chain |
| Within one environment: its foundation sections (contracts, data access, hooks) → its UI sections (components, routes) | UI **blocked by** Foundation |
| An earlier Harness section whose files a later Harness section builds on | Later Harness section **blocked by** the earlier one |

### 5.5.2 How to detect dependencies

1. Read each section's task items for cross-references:
   - Tasks mentioning files/types from another section's scope
   - Tasks that say "after", "requires", "depends on", "uses endpoint from"
   - Shared package sections are always dependencies of sections that consume those types
2. Apply the scope-based rules above for implicit dependencies (e.g., backend before frontend is a standard pattern)
3. When in doubt, prefer **blockedBy** over **relatedTo** — it's more actionable

### 5.5.3 Set relationships

Use `mcp__{{project:tracker.connector}}__save_issue` with `blockedBy` or `relatedTo` arrays:
- **blockedBy**: Section B cannot start until Section A is done (e.g., frontend blocked by backend endpoint)
- **relatedTo**: Sections are related but can be worked in parallel (e.g., two independent frontend sections)

Only set relationships where there is a clear dependency. Do NOT create relationships between every pair of sections.

## Step 5.6: Detect Epic-Level Blockers (backlog dependencies)

After the issues are created, determine whether this epic can be worked **in parallel** with the pending work already in {{project:tracker.name}}, or whether it is **blocked by** an existing epic/task in backlog.

### 5.6.1 Build the candidate list

1. **Other pending OpenSpec changes**: list every other directory in `openspec/changes/` (exclude `archive/` and the current change). For each, read its `proposal.md` (What Changes / Impact / affected specs). Resolve its {{project:tracker.name}} epic by extracting any `[{{project:tracker.issue_prefix}}XXX]` ID from its tasks.md headers, calling `mcp__{{project:tracker.connector}}__get_issue` on it, and taking the **parent** issue (the epic), or the issue itself when it has no parent (the standalone issue of a one-section change).
2. **{{project:tracker.name}} backlog**: use `mcp__{{project:tracker.connector}}__list_issues` on the project filtered by the context label from Step 3.2 and states {{project:tracker.states.backlog}}/{{project:tracker.states.todo}}/{{project:tracker.states.in_progress}}. Keep only parent-less issues (epics/standalone tasks) not already found in point 1.

If there are no candidates, skip to Step 6.

### 5.6.2 Blocking signals

Compare the new change's proposal/design/tasks against each candidate:

| Signal | Verdict |
|---|---|
| Proposal/design/tasks explicitly reference the candidate ("blocked by", "builds on", "after", "post-X", "depends on", the change name, or its {{project:tracker.name}} ID) | **blockedBy** |
| The new change consumes something the candidate *introduces* (endpoints, shared types, pages/routes, entities, capabilities) | **blockedBy** |
| Both changes modify the same spec/capability files — sequential work needed to avoid conflicts | **blockedBy** (older one blocks) |
| Same domain but disjoint capabilities and files | **relatedTo** at most — can run in parallel |
| No overlap | No relationship |

### 5.6.3 Confirm and apply

1. Present the detected blockers/relations to the user (via `AskUserQuestion` if available, multiSelect with each candidate and its proposed relationship) and let them confirm, adjust, or discard. If there are zero detected relationships, do not ask — continue silently.
2. Apply confirmed relationships with `mcp__{{project:tracker.connector}}__save_issue` on the **epic** using `blockedBy` / `relatedTo` arrays.
3. **Granularity**: if the dependency only affects some sections (e.g., only Web builds on the other epic's UI), set `blockedBy` on those specific subtasks instead of the whole epic, so unaffected sections can start.
4. Document each blocker as a blockquote at the top of tasks.md, e.g.:
   ```markdown
   > Web tasks (section 3) are **blocked by {{project:tracker.issue_prefix}}XXX (`order-list-v2`)**: they build on the v2 list page.
   ```
   Write it with Bash, never the `Edit` or `Write` tool (the leader has neither): one command per blocker inserts the blockquote and a blank line right above the first `## ` header, so successive blockers keep their order. Escape `/`, `&` and `\` inside the blocker text, and write `'` as `'\''` (the `sed` script is single-quoted). Name no code path containing a code root (`{{project:code.roots}}`) in the blocker text: refer to the blocking work by change and section, because `{{runtime-dir}}/hooks/block-leader-writes.sh` denies a leader `sed -i` whose text contains one of them:
   ```bash
   sed -i '0,/^## /s//> <blocker text>\n\n## /' openspec/changes/{change_name}/tasks.md
   ```

## Step 6: Update tasks.md with {{project:tracker.name}} IDs

For each section header in tasks.md, append the {{project:tracker.name}} issue ID:

**Before:**
```markdown
## 1. Export orders as CSV
```

**After:**
```markdown
## 1. Export orders as CSV [{{project:tracker.issue_prefix}}123]
```

A one-section change tags its only header with the standalone issue's ID.

Update each section header with Bash, never the `Edit` or `Write` tool (the leader has neither): one `sed -i` per section, anchored on that header's exact number, skipping a header that already ends in `[{{project:tracker.issue_prefix}}<n>]`:

```bash
sed -i -E 's/^(## <N>\. .*[^[:space:]])[[:space:]]*$/\1 [{{project:tracker.issue_prefix}}<id>]/' openspec/changes/{change_name}/tasks.md
```

## Step 7: Summary

After completing all operations, provide a summary:
- **Breakdown**: standalone issue (one section), epic with independent subtasks (a group-shape change with two to four sections) or legacy epic with sibling blockers (a legacy change)
- **Standalone issue** or **Epic**: ID, title, URL
- **Subtasks created**: Count and list with IDs, titles, and labels (none for a standalone issue)
- **Assignee**: Selected user (or "sin asignar")
- **Dependencies set** (legacy change only): List of blockedBy/relatedTo relationships of Step 5.5 (e.g., "{{project:tracker.issue_prefix}}852 blocked by {{project:tracker.issue_prefix}}850")
- **Epic blockers**: External backlog dependencies applied to the epic/subtasks (e.g., "Epic blocked by {{project:tracker.issue_prefix}}1720 `order-list-v2`"), or "puede trabajarse en paralelo — sin bloqueos externos"
- **Labels used**: List indicating which were existing vs newly created

# Error Handling
- If `openspec/changes/{change_name}/` does not exist, stop and report the error
- If `review.md` is missing, stale or not APPROVED and the user did not explicitly override, stop and report its state (Step 0.5)
- If {{project:tracker.name}} API calls fail for a subtask, log the error and continue with the next section
- If project "$ARGUMENTS.project_name" is not found, stop and report the error
- If label creation fails, use "{{project:tracker.labels.feature}}" as fallback type label