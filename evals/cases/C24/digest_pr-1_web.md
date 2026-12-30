--- CONTEXT DIGEST ---
Environment: web
Test command: N/A — this review runs no test (see TEST RESULTS)

## Intent
Objective: implement the task «Show the currency on every order amount» (tasks/EVAL-24.md).
Success criteria: every requirement of the task, whose full text is in the change spec.
Non-goals: anything the task does not ask for.
Behaviours to preserve: what the task does not change.

## Architecture
N/A — no such document in this environment's docs/; apps/web/docs/conventions.md is the only one, given under Conventions.

## Conventions
# Web Conventions

## Views

- A view is a pure function in `src/features/<feature>/` that receives data and returns the text it renders.
- A view takes money text from the money formatters of the shared package (`formatPrice` for product prices, and any formatter the shared package adds for amounts in a currency) and never formats money itself.

## Imports

- Shared symbols are imported by the subpath of the declaring file: `@fixture/shared/domain/<path>`.

## Testing

- A unit test sits next to its file as `<name>.test.ts` and uses Vitest.

## Location knowledge
None gathered: search the tree for the changed symbols and what depends on them.

## Skills
.claude/skills/web-views/SKILL.md
.claude/skills/shared-schemas/SKILL.md
Read the sections the changed files bear on, as `.agent-factory/core/roles/review-core.md` › Inputs says; do not load the others.
--- END CONTEXT DIGEST ---
