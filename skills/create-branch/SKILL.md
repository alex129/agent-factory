---
name: create-branch
description: Create a git branch from a {{project:tracker.name}} task ID following the project's branch-naming and conventional-commit conventions.
---

# /create-branch

Create a git branch based on the project's versioning system.

## Usage

```
/create-branch <TASK_ID>
```

Example: `/create-branch {{project:tracker.issue_prefix}}108`

## Instructions

{{slot:create-branch-conventions}}
1. Extract the identifier of the given task (e.g. `{{project:tracker.issue_prefix}}108`)
2. Determine the branch type from the nature of the task:
   - `feat/` for new features
   - `fix/` for bug fixes
   - `refactor/` for refactorings
   - `docs/` for documentation
   - `chore/` for maintenance
   - Other types as the project's conventions define them
3. Propose the branch name to the user in the format `{type}/{{project:tracker.branch_prefix}}{number}-{kebab-description}`
4. **Wait for the user's approval** before creating the branch

## Process

1. **Validate input**: Check that a valid task ID was given
2. **Read conventions**: Check the project's branch format
3. **Propose name**: Show the user the proposed branch name and ask for confirmation
4. **Create branch**: Run `git checkout -b <branch-name>` from the current HEAD
5. **Confirm**: Show the created branch and its state

## Notes

- ALWAYS create the branch from the current HEAD. NEVER switch to main, develop or any other branch before creating the new branch
- The branch types follow the same types as the project's conventional commits
