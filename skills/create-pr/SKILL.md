---
name: create-pr
description: Create a pull request using the GitHub MCP. Assumes code is already pushed.
---

# Create Pull Request

Create a PR from the current branch to `$ARGUMENTS.base` using the GitHub MCP.

## Assumptions

When the user calls `/create-pr`, the code is **already committed and pushed**. Do NOT run git status, git add, git commit, or git push. Go straight to drafting the PR.

## Step 1: Always Get Branch Name

**Always** run `git branch --show-current` to get the current branch name. This is lightweight and needed to:
1. Extract the **commit type** from the branch prefix (e.g., `feat/...` → `feat`)
2. Extract the **Linear issue ID** if present (e.g., `feat/flux-680-description` → `FLUX-680`)

## Step 2: Gather Context

**Use your conversation context first.** Do NOT run git log, git diff, or read files to "understand" changes you already made.

- **You have conversation context** (you made the changes): Draft the PR directly from what you know. Do NOT run any git commands to "confirm" — just draft.
- **You have NO conversation context** (fresh conversation, user just says `/create-pr`): Then and only then, run `git log $ARGUMENTS.base..HEAD --oneline` and `git diff $ARGUMENTS.base...HEAD --stat` to understand the changes.

## Step 3: Resolve Linear Issue

**Priority order** for Linear issue ID:
1. `$ARGUMENTS.issue` if provided
2. Issue ID extracted from branch name (pattern: `*/flux-XXX-*` or `*/FLUX-XXX-*`)
3. Issue discussed in conversation context

If an issue ID is found from **any** source, fetch it via `mcp__linear-server__get_issue` to get the title. Use the issue title as the basis for the PR description.

## Step 4: Determine Scope

Determine the scope from the changed files:
- `apps/backend/` → `backend`
- `apps/web/` → `web`
- `apps/mobile/` → `mobile`
- `packages/shared/` → `shared`
- Multiple areas → use the primary one, or omit scope if truly mixed

Use conversation context to determine scope. Only run `git diff $ARGUMENTS.base...HEAD --stat` if you have no context.

## Step 5: Draft PR Title

The PR title **MUST** follow this format:

```
emoji type(scope): description (FLUX-XXX)
```

### Emoji Map

| Type | Emoji |
|------|-------|
| feat | ✨ |
| fix | 🐛 |
| refactor | ♻️ |
| docs | 📝 |
| chore | 🔧 |
| style | 🎨 |
| perf | ⚡ |
| test | ✅ |
| build | 📦 |
| ci | 👷 |
| db | 🗃️ |
| revert | ⏪ |

### Title Rules

- Max 100 characters (matches commitlint `header-max-length`)
- Always include the emoji matching the commit type
- Always include the type from the branch prefix
- Always include scope in parentheses (unless truly ambiguous)
- Include `(FLUX-XXX)` at the end if a Linear issue was found
- Description should be concise and derived from the Linear issue title or conversation context

### Examples

- `✨ feat(web): implement contact detail work orders tab (FLUX-680)`
- `🐛 fix(backend): resolve auth token refresh race condition (FLUX-450)`
- `♻️ refactor(mobile): extract navigation hook from main layout`
- `📝 docs(shared): update API contract documentation (FLUX-300)`
- `🔧 chore(backend): update Prisma dependencies`

## Step 6: Draft PR Body & Confirm

Draft the body with:
- **Summary** section with 1-3 bullet points
- **Test Plan** section
- **Aprendizajes incorporados** section — present whenever the run produced an `openspec/progress/curation_{change}.md` (the curator ran): one bullet per learning with its evidence and the doc file edited, or, when the report says `No-op`, a line stating that no learnings were incorporated. Omit it only when the curator did not run.

**Show the user the draft title and body. Ask for confirmation or edits before creating.**

## Step 7: Create PR

Create the PR using `mcp__github__create_pull_request` targeting `$ARGUMENTS.base`. Return the PR URL.

## Rules

- NEVER create the PR without showing the draft to the user first.
- NEVER run git log/diff/show to "review" changes you already made in this conversation. You already know.
- If the current branch has no commits ahead of `$ARGUMENTS.base`, tell the user and stop.
- Always include `{{attribution}}` at the bottom of the body.
