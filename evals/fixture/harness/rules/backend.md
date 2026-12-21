---
paths:
  - "{{project:environments.backend.paths}}**"
---

# API — Critical Rules

{{project-if:environments.backend.docs.conventions}} Each rule is stated in full in `{{project:environments.backend.docs.path}}{{project:environments.backend.docs.conventions}}` › the section named.

1. A use case returns a result object and never throws — › Use cases
2. A handler validates its input with a shared schema — › HTTP
3. Tests sit next to their file — › Testing
4. Run only the scoped checks your role's hook allows (`pnpm --filter api exec vitest run <file>.test.ts …`); `{{project:environments.backend.test_command}}` is the orchestrator's verification gate

{{project-if:environments.backend.docs.conventions}} For details: `{{project:environments.backend.docs.path}}{{project:environments.backend.docs.conventions}}` (rules) + the `.claude/skills/api-handlers` skill
