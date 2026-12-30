--- CONTEXT DIGEST ---
Environment: backend
Test command: N/A — this review runs no test (see TEST RESULTS)

## Intent
Objective: implement the task «Low stock endpoint» (tasks/EVAL-27.md).
Success criteria: every requirement of the task, whose full text is in the change spec.
Non-goals: anything the task does not ask for.
Behaviours to preserve: what the task does not change.

## Architecture
N/A — no such document in this environment's docs/; apps/api/docs/conventions.md is the only one, given under Conventions.

## Conventions
# API Conventions

## Layers

- `src/application/` holds use cases and the repository contracts they depend on.
- `src/infrastructure/` holds the adapters of those contracts.
- `src/http/` holds handlers: a handler validates its input with a shared schema and answers `{ status, body }`.

## Use cases

- A use case is a function that receives its repository as its first parameter.
- A use case returns a result object (`{ ok: true, … }` or `{ ok: false, error }`) and never throws.

## HTTP

- A handler answers 200 with the data, 400 with `{ error: 'invalid-query' }` for an input its schema rejects and 404 with `{ error: 'not-found' }` for an unknown id.

## Testing

- A unit test sits next to its file as `<name>.test.ts`, uses Vitest and the in-memory repository.

## Location knowledge
None gathered: search the tree for the changed symbols and what depends on them.

## Skills
.claude/skills/api-handlers/SKILL.md
.claude/skills/shared-schemas/SKILL.md
Read the sections the changed files bear on, as `.agent-factory/core/roles/review-core.md` › Inputs says; do not load the others.
--- END CONTEXT DIGEST ---
