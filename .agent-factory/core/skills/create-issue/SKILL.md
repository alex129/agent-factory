---
name: create-issue
description: Create a new well-structured {{project:tracker.name}} issue from context provided by the user (Figma, descriptions, screenshots).
---

# Create {{project:tracker.name}} Issue

You help the user create a new, well-structured {{project:tracker.name}} issue from scratch. This is a standalone command — it does NOT start any implementation or SDD flow.

## Step 1: Gather Context

Present this to the user:

```
Creating issue: "$ARGUMENTS.title"
Scope: $ARGUMENTS.scope

Share everything you have so I can write a complete issue:

  1. Figma link or screenshots (paste them here)
  2. Description of the flow / user behavior
  3. What already exists (backend endpoints, existing pages)
  4. Edge cases or special requirements
  5. Known solution, prior investigation, or reference implementations (if any)
  6. Anything else relevant

Paste everything here.
```

Wait for the user to provide context. The user may paste screenshots, Figma links, text descriptions, or any combination. If the user already provided context in prior messages, use that instead of asking again.

## Step 2: Write the Issue

Using the user's context, write the issue description following this structure:

```markdown
## What
What the feature does from the user perspective (1-2 sentences).

## Why
Business value / user problem being solved (1-2 sentences).

## Expected Behavior
Bullet list of user interactions and system responses:
- When user does X, system shows Y
- Component Z appears with these options
- On success, user sees confirmation

## Acceptance Criteria
[Gherkin, as Rules for writing says.]
Scenario: <short name of the behaviour>
  Given <starting state>
  When <user action or event>
  Then <observable result>

## Visual Reference
[Standard shape, copied from the exploration's `## Design` when `explore` approved a design (with `Fuente: artifact`, each artboard has its PNG beside it: `project/X.dc.html` → `project/X.png`):
- Fuente: artifact | figma | images | url
- Enlace: <link, or the attached images>
- Pantallas: <pantalla · estado> → <lámina/frame/imagen> @ <ancho>   (one line per screen and state)
- Aprobado por: <who>, <when>
- Partes aproximadas: <parts, or none>
- Desviaciones decididas: <lámina · qué difiere · decisión · quién>, or none
Omit when there is no design, no screenshots and no link; never link a rejected design.]

## Context
- What already exists (pages, endpoints, components mentioned by user)
- What needs to be created vs modified

## Edge Cases
- What happens when list is empty
- What happens on error
- Loading states
- Responsive behavior (if relevant)

## Technical Notes
[OPTIONAL — include ONLY when the solution is already known from a prior
investigation (done in this session or provided by the user). Omit entirely
otherwise.]
- Root cause with file:line references
- Proposed fix and any design decisions already agreed with the user
- Reference implementations: places in the codebase where the desired
  behavior is already done right (file:line)
- Anything that saves the developer from re-investigating from scratch

[When a plan exists (from `explore`), end the description with the
`+++ Agent notes` block of the technical issue below, in place of `## Technical Notes`.]
```

Several independent groups (`explore` › Gate Before Issue) create an epic with one subtask per group, each with its own plan. The issue's Gherkin, tasks and groups come from the exploration's `## Plan`. A design's base group (`explore` › Gate Before Issue › Design groups) is not a subtask: it is a standalone issue created first, outside the epic, and each screen group's subtask carries `blockedBy` set to it. The base issue's `## Visual Reference` lists under `Pantallas:` only the screens its change reaches whose board shows nothing beyond that change; every other board that draws its components (a screen a screen group redesigns, a component no screen uses yet) is named as reference in the `- Design:` line of its Agent notes. That line says where each board it names can be opened (the design's link or source). With no `Pantallas:` line left, it has no `## Visual Reference`, only that `- Design:` line. In a note with `groups: ordered` (`explore-implement`), each group with a `Depends on: <n>` line becomes a subtask with `blockedBy` set to the subtask of group `<n>`, created first.

**Technical issue (non-product work).** Work that changes no product behaviour — the harness and agent flow, CI, infrastructure, tooling, a refactor, docs: its issue carries the plan, and `/task` implements it from there. Use this shape instead, with the plan from the exploration (`explore` › Gate Before Issue › 2) or from the user's context:

```markdown
## What
What changes (1-2 sentences).

## Why
The problem and why it is worth solving now.

## Done when
- Verifiable checklist of the outcome

+++ Agent notes

Environment: <an environment id of the Environment Config table, or harness> · Size: <S | M | L>
Convention changes: <path>[, <path>]   (only when a task edits a protected path: a conventions doc, a linter config of `ci.lint_config` or `.agents/skills/`; omit otherwise)

### Design
- <decision> — <why> — <alternative rejected>; facts as `file:line`

### Tasks
1. <task, with the exact paths it touches>
2. <test task, marked `(test)`, with its test file path>

- Motion: <copied from the exploration's group; UI groups only>
- Design: <copied from the exploration's group; design groups only>

### Verify
- <commands that prove it, e.g. the quick checks of the environment's row of Environment Config>
{{project-if:tests.verification.harness}} - <for a harness change, `{{project:tests.verification.harness}}`>

### Evidence
{{project-if:graph}} - <graph commands and searches the design rests on>
{{project-unless:graph}} - <searches the design rests on>

+++
```

When a design was approved in `explore`, a technical issue also carries a `## Visual Reference` (standard shape as above), between `## Done when` and `+++ Agent notes`; a design's base issue with no `Pantallas:` line left carries none, only its `- Design:` line.

The `Convention changes:` line is the issue's permission for the run to edit those paths (a listed directory covers every path under it): `/task` passes it to the run record and the `block-convention-writes` hook blocks a change to any other conventions doc, linter config of `ci.lint_config` or project skill, unless a pull request answer grants it later (`deliver-pr` › Review comments in later turns). Write it whenever a plan task edits one of them, and show it in the Issue Readiness summary of `explore`; an issue with no such task has no line.

The business-language rule below does not apply to a technical issue.

**Rules for writing:**
- Write in **business language**, NOT technical (no file names, no hook names, no component names)
  - Exception: the `## Technical Notes` section is the ONE place for technical detail — file paths, line numbers, hooks, components, commits. Keep all of it there and out of the other sections.
- `## Technical Notes` must come from real prior investigation — never speculate to fill it. No investigation → no section, so the developer knows to investigate from scratch.
- `## Acceptance Criteria` is mandatory for an issue that changes user-visible behaviour: one Gherkin `Scenario` per behaviour, each with `Given` / `When` / `Then`, in business language, a decision with an observable effect (billing, permissions, state, limit) included. For any other issue (a dependency bump, a refactor) it is optional.
- Focus on **WHAT and WHY**, not HOW
- Ask for the minimum, per the `## Simplicity` rule of the project instructions; when a standard tool covers the idea, name it in the issue
- Keep it concise but complete
- Include ALL context the user provided
- If user shared Figma screenshots, describe the visual elements you see

## Step 3: Determine Labels

Based on the scope argument and issue content, determine labels:

**Type label** (pick one):
| Label | When |
|-------|------|
| {{project:tracker.labels.feature}} | New functionality |
| {{project:tracker.labels.improvement}} | Enhancement to existing feature |
| {{project:tracker.labels.bug}} | Fix for broken behavior |
| {{project:tracker.labels.refactor}} | Code restructuring |

**Scope label** (from argument): the label of each environment the issue touches, as the {{project:tracker.name}} team names it (an environment of the Environment Config table), or `{{project:tracker.labels.harness}}` for a harness change.

**Context label**: derive it from the issue domain when the team has a matching label; otherwise omit it.

## Step 4: Present & Confirm

Before presenting, when the issue carries a `## Visual Reference` or is a design's base issue with only a `- Design:` line, check that the exploration note of this issue (`.agent-runs/explorations/<slug>.md`, the one whose `## Design` is the issue's Visual Reference or, for that base issue, whose `## Plan` carries that line) exists with a `## Shared components` table that covers every screen of the issue's `Pantallas:` lines (`explore` › Gate Before Issue › Design groups), and a `## Design checks` table whose every row carries a decision. Without the note, with a screen of the `Pantallas:` lines missing from the Shared components table, without the Design checks table, with a `Pantallas:` line of the issue or a board its `- Design:` line names as reference that has no row in `## Design checks`, or with a Design checks row without a decision, stop before creating anything and ask the user to go through `/explore` first.

Check that an issue changing user-visible behaviour carries its `## Acceptance Criteria` section with at least one Gherkin scenario. When it is missing, write it from the context first, or flag what is missing.

When `explore-implement` calls this skill, the user's yes to its question already covers the creation: run these checks, then go to Step 5 without presenting the issue or asking.

Present the complete issue to the user:

```
## New Issue

**Title**: $ARGUMENTS.title (or suggest improved title)
**Labels**: {type} + {scope} + {context}
**Priority**: {suggested: 3=Normal, adjust based on content}

---

{written description}

---

Create this issue in {{project:tracker.name}}?
  1. Yes, create it
  2. Let me edit first (tell me what to change)
  3. Cancel
```

## Step 5: Create in {{project:tracker.name}}

If the user approves (option 1), or `explore-implement` called this skill:
- Create it by {{project:tracker.create}}, with:
{{project-if:tracker.team}}   - `team`: "{{project:tracker.team}}"
  - `title`: the title (original or improved)
  - `description`: the written description
  - `labels`: the determined labels
  - `priority`: the suggested priority
  {{project-if:tracker.project}} - `project`: "{{project:tracker.project}}"
- Confirm the creation:

```
Issue {{{project:tracker.issue_prefix}}XXX} created in {{project:tracker.name}}: {url}

Want to start implementing it?
  - /task {{{project:tracker.issue_prefix}}XXX}
```

When `explore-implement` called this skill, leave out the question and its command.

Create subtasks only for independent groups (`explore` › Gate Before Issue), or for the groups of a note with `groups: ordered`: one sub-issue per group, with `parentId` the main issue ID and the group's scope label. Outside such a note, work whose parts depend on each other (a backend and the frontend that consumes it) stays one issue, and the one dependency allowed is the base issue of an epic with several screen groups: create it first as a standalone issue (no `parentId`), then create each screen issue with `blockedBy` set to it. It counts within the maximum of 4 groups. A single-screen plan has no base issue: its shared component change or creation goes in its own batch of the same issue, before the screens.

If the user wants edits (option 2):
- Apply their requested changes
- Present the updated version again
- Loop until approved or cancelled

If cancelled (option 3):
- Do nothing, end the command

## Notes

- This command ONLY creates issues. It does NOT start implementation.
- After creating, suggest `/task {{{project:tracker.issue_prefix}}XXX}`
- If the user provides very little context, still write the best issue you can and flag what's missing
