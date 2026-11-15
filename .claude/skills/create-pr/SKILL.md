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

Determine the scope from the changed files: the environment whose path prefix holds them.

| Path prefix | Environment |
|---|---|
| `roles/`, `modes/`, `hooks/`, `providers/`, `skills/`, `skill-evals/`, `scripts/`, `bin/`, `runtime/`, `fixtures/`, `acceptance/`, `harness/`, `docs/`, `.github/`, `roles.yaml`, `instructions.md`, `term-check.yaml`, `package.json` | harness |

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


## Step 6: Rollback Assessment (only when the branch adds or modifies migrations)

This step always runs its git commands, with or without conversation context: it is detection, not a review of changes you already know.

1. **Detect.** Run `git fetch --no-tags origin $ARGUMENTS.base` and take the merge-base with `git merge-base origin/$ARGUMENTS.base HEAD` (for a stacked PR, `$ARGUMENTS.base` is the blocker's branch). List the migration paths the branch touches with `git diff --name-only --no-renames --diff-filter=AMD <merge-base>...HEAD -- none (the package has no database or migrations)`; `--no-renames` reports a renamed folder as a delete of its old path plus an add of its new one. Reduce each path to its folder `none (the package has no database or migrations)<folder>/`; a file directly under that path (`none (the package has no database or migrations)`) is not a migration folder. A folder that exists at the merge-base (`git ls-tree <merge-base> none (the package has no database or migrations)` lists it) is **modified after merge** whether the branch edits, deletes or renames it away; every other folder is **added** when it still exists at `HEAD`. The three-dot form leaves out folders that reached the branch by merging the base: they are not part of this PR. When both lists are empty, skip the rest of this step: no revert-planner and no `Rollback` section.
2. **Launch** exactly one `revert-planner` sub-agent — on Claude the Agent tool with `subagent_type: 'revert-planner'`, on Codex a sub-agent with `agent_type = "revert-planner"`. The prompt must contain:
   - A `--- CONTEXT DIGEST ---` … `--- END CONTEXT DIGEST ---` block with `## Intent` (Objective, Success criteria, Non-goals, Behaviours to preserve — from the Linear issue of Step 3 or the conversation context) and `## Skills` naming `none (the package has no database or migrations)/SKILL.md` (the `## Rollback classes` rubric) and `none (the package has no database or migrations)/SKILL.md` (codecs and `z.enum`s the previous code parses) under your provider's skills directory (`.claude/skills/` on Claude, `.codex/skills/` on Codex).
   - The base ref `origin/$ARGUMENTS.base` and its merge-base SHA with `HEAD`.
   - The list of **added** migration folders, or `Ninguna`.
   - The list of folders flagged **modified after merge** (always 🔴), or `Ninguna` — both lists are always present.
   - Report path: `openspec/progress/revert_{change}.md`, `{change}` being the OpenSpec change of the branch when there is one, otherwise the Linear issue ID (`FLUX-XXX`), otherwise the branch name with `/` replaced by `-`.
3. **Read** the report it references (`done -> openspec/progress/revert_{change}.md`) and keep its `### Rollback` section verbatim for the body. The assessment is informative only: a 🟡 or 🔴 never stops the PR and never becomes a question to the user.
4. **Fail-soft.** If the launch fails, it dies before writing its report, or it fails again after ONE relaunch (rate limit, timeout, invalid output), do not retry a third time: the section is the single line `Rollback: no evaluado — <motivo>`.

## Step 7: Draft PR Body & Confirm

Draft the body with:
- **Summary** section with 1-3 bullet points
- **Test Plan** section
- **Aprendizajes en cola** section — present whenever the queue file `openspec/learnings/pending/FLUX-XXX.md` of the PR's Linear issue exists on the branch (progress files are already deleted when the PR is created, so read the queue file, not a curation report): the queue file path and a table with one row per entry (rule, kind invariant / procedure, proposed destination, size). Omit it when that file does not exist.
- **Rollback** section — right after "Aprendizajes en cola", present whenever Step 6 found added or modified migration folders: the `### Rollback` section of the revert-planner report copied unchanged under the heading `## Rollback` — never summarised, reworded or re-classified — or the single line `Rollback: no evaluado — <motivo>` when it could not run. Omit it when the branch neither adds nor modifies a migration folder.

**Show the user the draft title and body. Ask for confirmation or edits before creating.**

## Step 8: Create PR

Create the PR using `mcp__github__create_pull_request` targeting `$ARGUMENTS.base`. Once it is created, delete `openspec/progress/revert_{change}.md` when Step 6 wrote it (it is never committed). Return the PR URL.

## Rules

- NEVER create the PR without showing the draft to the user first.
- NEVER run git log/diff/show to "review" changes you already made in this conversation. You already know. The migration detection of Step 6 is not a review and always runs.
- NEVER create a PR that adds or modifies a migration folder without its `## Rollback` section (Step 6), and never treat its level as a reason to stop.
- If the current branch has no commits ahead of `$ARGUMENTS.base`, tell the user and stop.
- Always include `Generated with [Claude Code](https://claude.com/claude-code)` at the bottom of the body.
