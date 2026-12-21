## Rules

- Write no comments or JSDoc in code: names and tests carry the intent, and a comment drifts from the code with nothing checking it.
- Commit only on an explicit order from the user, because a commit is shared history that is hard to take back.

## Simplicity

- The smallest change that meets the goal.
- A standard tool or library that already covers the need is used as it is.

## Pipeline

`/task <{{project:tracker.issue_prefix}}XXX>` — full pipeline

### Test commands

{{project-block:test-commands}}

## Documentation per environment

Sub-agents read on demand:
- `{{project:environments.app.docs.path}}` — {{project:environments.app.label}}

## Agent harness

This agent configuration is generated from `harness/` (+ `.agents/skills/`). Do not edit `.claude/`, `.codex/`, `CLAUDE.md` or `AGENTS.md` by hand: `agent-factory build` generates them and denies the Edit tool on them, so change their sources instead.
