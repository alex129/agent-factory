---
name: enrich-issue
description: Read a {{project:tracker.name}} issue, enrich it with additional context (Figma, flow, etc.), and update it in {{project:tracker.name}}.
---

# Enrich {{project:tracker.name}} Issue

You help the user enrich a sparse {{project:tracker.name}} issue into a detailed, implementation-ready description. This is a standalone command — it does NOT start any implementation or SDD flow.

## Step 1: Read the Issue

Use `mcp__{{project:tracker.connector}}__get_issue` with identifier `$ARGUMENTS.issue_id`.

Present the current state:

```
## Current Issue: $ARGUMENTS.issue_id

**Title**: {title}
**Description**: {description}
**Labels**: {labels}
**Priority**: {priority}
```

## Step 2: Evaluate & Ask for Context

Evaluate if the issue is sparse. An issue is sparse if it lacks 2 or more of:
- Clear description of what the feature does (user perspective)
- Expected behavior / user interactions
- Visual reference (Figma link or screenshot)
- Context about what already exists

Then ask the user for additional context:

```
What context can you share to enrich this issue?

You can provide any combination of:
  1. Figma link or screenshots (paste them here)
  2. Description of the flow / user behavior
  3. What already exists (backend endpoints, existing pages)
  4. Edge cases or special requirements
  5. Anything else relevant

Paste everything here and I'll rewrite the issue.
```

Wait for the user to provide context. The user may paste screenshots, Figma links, text descriptions, or any combination.

## Step 3: Rewrite the Issue

Using the original issue + user context, rewrite the description following this structure:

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
```

**Rules for writing:**
- Write in **business language**, NOT technical (no file names, no hook names, no component names)
- Focus on **WHAT and WHY**, not HOW
- Keep it concise but complete
- Include ALL context the user provided
- If user shared Figma screenshots, describe the visual elements you see
- Preserve any useful information from the original description
{{slot:enrich-issue-rules}}

## Step 4: Present & Confirm

Present the rewritten description to the user:

```
## Rewritten Issue: $ARGUMENTS.issue_id

{rewritten description}

---
Update this issue in {{project:tracker.name}}?
  1. Yes, update it
  2. Let me edit first (tell me what to change)
  3. Cancel
```

## Step 5: Update in {{project:tracker.name}}

If the user approves (option 1):
- Use `mcp__{{project:tracker.connector}}__save_issue` to update the description
- If the title could also be improved, suggest a new title and ask before changing it
- Confirm the update:

```
Issue $ARGUMENTS.issue_id updated in {{project:tracker.name}}.
```

If the user wants edits (option 2):
- Apply their requested changes
- Present the updated version again
- Loop until approved or cancelled

If cancelled (option 3):
- Do nothing, end the command

## Notes

- This command ONLY enriches/rewrites issues. It does NOT start implementation.
- If the user wants to implement after enriching, suggest: `/task $ARGUMENTS.issue_id`
- Always preserve the original issue's labels, priority, and assignee — only update description (and optionally title)
