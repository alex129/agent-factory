---
name: create-issue
description: Create a new well-structured Linear issue from context provided by the user (Figma, descriptions, screenshots).
---

# Create Linear Issue

You help the user create a new, well-structured Linear issue from scratch. This is a standalone command — it does NOT start any implementation or SDD flow.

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
[Gherkin. Mandatory when the issue changes user-visible or spec-specified behaviour; optional otherwise.]
Scenario: <short name of the behaviour>
  Given <starting state>
  When <user action or event>
  Then <observable result>

## Visual Reference
[Figma link if provided, or description of the UI from screenshots]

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
- Anything that saves the implementer from re-investigating from scratch
```

**Rules for writing:**
- Write in **business language**, NOT technical (no file names, no hook names, no component names)
  - Exception: the `## Technical Notes` section is the ONE place for technical detail — file paths, line numbers, hooks, components, commits. Keep all of it there and out of the other sections.
- `## Technical Notes` must come from real prior investigation — never speculate to fill it. No investigation → no section, so the implementer knows to investigate from scratch.
- `## Acceptance Criteria` is mandatory for an issue that changes user-visible or spec-specified behaviour: one Gherkin `Scenario` per behaviour, each with `Given` / `When` / `Then`, in business language. For any other issue (a dependency bump, a refactor) it is optional.
- Focus on **WHAT and WHY**, not HOW
- Ask for the minimum, per the `## Simplicidad` rule of the project instructions: describe the smallest change that meets the goal; when a standard tool already covers the idea, name it and ask for it as it is; ask for no custom script, check or condition unless the user stated a concrete need for it
- Keep it concise but complete
- Include ALL context the user provided
- If user shared Figma screenshots, describe the visual elements you see

## Step 3: Determine Labels

Based on the scope argument and issue content, determine labels:

**Type label** (pick one):
| Label | When |
|-------|------|
| Feature | New functionality |
| Improvement | Enhancement to existing feature |
| Bug | Fix for broken behavior |
| Refactor | Code restructuring |

**Scope label** (from argument):
| Scope | Labels |
|-------|--------|
| frontend | Frontend |
| backend | Backend |
| both | Frontend + Backend |

**Context label**: Derive from the issue domain (e.g., "Contact", "Work Order", "Asset", "Protocol").

## Step 4: Present & Confirm

Before presenting, check that an issue changing user-visible or spec-specified behaviour carries its `## Acceptance Criteria` section with at least one Gherkin scenario. When it is missing, write it from the context first, or flag what is missing.

Present the complete issue to the user:

```
## New Issue

**Title**: $ARGUMENTS.title (or suggest improved title)
**Labels**: {type} + {scope} + {context}
**Priority**: {suggested: 3=Normal, adjust based on content}

---

{written description}

---

Create this issue in Linear?
  1. Yes, create it
  2. Let me edit first (tell me what to change)
  3. Cancel
```

## Step 5: Create in Linear

If the user approves (option 1):
- Use `mcp__linear-server__create_issue` with:
  - `team`: "Fluxput"
  - `title`: the title (original or improved)
  - `description`: the written description
  - `labels`: the determined labels
  - `priority`: the suggested priority
- Confirm the creation:

```
Issue {FLUX-XXX} created in Linear: {url}

Want to start implementing it?
  - /task-frontend {FLUX-XXX}
  - /task-backend {FLUX-XXX}
```

If scope is "both", also suggest creating subtasks:

```
This issue has both frontend and backend scope. Want me to create subtasks?
  - [Backend] subtask assigned to Alejandro
  - [Frontend] subtask assigned to Victor
```

If the user wants subtasks, create them as sub-issues with:
- `parentId`: the main issue ID
- Backend subtask: label "Backend", assignee "Alejandro"
- Frontend subtask: label "Frontend", assignee "Victor", `blockedBy`: backend subtask ID

If the user wants edits (option 2):
- Apply their requested changes
- Present the updated version again
- Loop until approved or cancelled

If cancelled (option 3):
- Do nothing, end the command

## Notes

- This command ONLY creates issues. It does NOT start implementation.
- After creating, suggest the appropriate `/task-frontend` or `/task-backend` command
- If the user provides very little context, still write the best issue you can and flag what's missing
