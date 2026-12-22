## Unbreakable rules

- Biome enforces (root `biome.json`): no non-null `!`, no barrel files or re-exports
- `packages/shared` is imported by the subpath of the declaring file (`@fixture/shared/domain/<path>`)
- NEVER comments or JSDoc in code
- NEVER commit without an explicit order from the user
- ALWAYS pnpm from the root of the monorepo
- NEVER `cd` and an output redirection (`>`, `>>`, `2>&1`) in the same command; use absolute paths or `pnpm --filter`

## Simplicity

- The smallest change that meets the goal.
- A standard tool or library that already covers the need is used as it is.

## Pipeline

`/task <{{project:tracker.issue_prefix}}XXX>` — full pipeline; the task is the file `tasks/<ID>.md` of the repository, read with no tracker call

### Test commands

{{project-block:test-commands}}

## Documentation per environment

Sub-agents read on demand:
- `{{project:environments.backend.docs.path}}` — {{project:environments.backend.label}}
- `{{project:environments.web.docs.path}}` — {{project:environments.web.label}}
- `apps/storefront/docs/` — Storefront (web)
- `{{project:environments.shared.docs.path}}` — {{project:environments.shared.label}}

## Agent harness

This agent configuration is generated from `harness/` (+ `.agents/skills/`). NEVER edit `.claude/`, `.codex/`, `CLAUDE.md` or `AGENTS.md` by hand: they are generated artefacts.
