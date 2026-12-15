## Unbreakable rules

- NEVER comments or JSDoc in code
- NEVER commit without an explicit order from the user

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

This agent configuration is generated from `harness/` (+ `.agents/skills/`). NEVER edit `.claude/`, `.codex/`, `CLAUDE.md` or `AGENTS.md` by hand: they are generated artefacts.
