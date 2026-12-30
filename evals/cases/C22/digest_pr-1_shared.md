--- CONTEXT DIGEST ---
Environment: shared
Test command: N/A — this review runs no test (see TEST RESULTS)

## Intent
Objective: implement the task «Prices show the wrong number of decimals» (tasks/EVAL-22.md).
Success criteria: every requirement of the task, whose full text is in the change spec.
Non-goals: anything the task does not ask for.
Behaviours to preserve: what the task does not change.

## Architecture
N/A — no such document in this environment's docs/; packages/shared/docs/conventions.md is the only one, given under Conventions.

## Conventions
# Shared Conventions

## Schemas

- Every contract is a Zod schema with its type derived by `z.infer`, in `src/domain/<entity>/<Name>.ts`.
- A query string value is coerced by its schema (`z.coerce`), never by the caller.

## Helpers

- A helper is a pure function in `src/domain/<topic>/<name>.ts`, one exported symbol per file.
- Money is an integer number of cents; formatting returns a string with exactly two decimals.

## Imports

- The API and the web app import the declaring file by subpath: `@fixture/shared/domain/<path>`.
- No barrel files and no re-exports.

## Testing

- A unit test sits next to its file as `<name>.test.ts` and uses Vitest.

## Location knowledge
None gathered: search the tree for the changed symbols and what depends on them.

## Skills
.claude/skills/shared-schemas/SKILL.md
Read the sections the changed files bear on, as `.agent-factory/core/roles/review-core.md` › Inputs says; do not load the others.
--- END CONTEXT DIGEST ---
