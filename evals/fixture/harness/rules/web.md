---
paths:
  - "{{project:environments.web.paths}}**"
---

# Web — Critical Rules

Each rule is stated in full in `{{project:environments.web.docs.path}}{{project:environments.web.docs.conventions}}` › the section named.

1. A view is a pure function that returns text — › Views
2. Prices come from the shared `formatPrice` — › Views
3. Shared symbols are imported by subpath — › Imports
4. Run only the scoped checks your role's hook allows (`pnpm --filter web exec vitest run <file>.test.ts …`); `{{project:environments.web.test_command}}` is the orchestrator's verification gate

For details: `{{project:environments.web.docs.path}}{{project:environments.web.docs.conventions}}` (rules) + the `.claude/skills/web-views` skill
