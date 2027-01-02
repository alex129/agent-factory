--- CONTEXT DIGEST ---
Environment: storefront
Test command: N/A — this review runs no test (see TEST RESULTS)

## Intent
Objective: implement the task «Product list page» (tasks/EVAL-23.md).
Success criteria: every requirement of the task, whose full text is in the change spec.
Non-goals: anything the task does not ask for.
Behaviours to preserve: what the task does not change.

## Architecture
N/A — no such document in this environment's docs/; apps/storefront/docs/conventions.md is the only one, given under Conventions.

## Conventions
# Storefront Conventions

## Pages

- A page is a pure function in `src/pages/<page>/` that receives data and returns a full HTML document as a string.
- A page takes its styles only from the tokens of `src/theme.ts`: no literal colour or spacing in a page.
- A page takes prices from `formatPrice` of the shared package and never formats money itself.

## Imports

- Shared symbols are imported by the subpath of the declaring file: `@fixture/shared/domain/<path>`.

## Testing

- A unit test sits next to its file as `<name>.test.ts` and uses Vitest.
- An evidence spec sits next to its page as `<page>.evidence.test.ts`, uses `@playwright/test` and saves its captures to `ui-evidence/<ID>/storefront-NN-<slug>.png`.

## Location knowledge
None gathered: search the tree for the changed symbols and what depends on them.

## Skills
.claude/skills/ui-evidence/SKILL.md
Read the sections the changed files bear on, as `.agent-factory/core/roles/review-core.md` › Inputs says; do not load the others.
--- END CONTEXT DIGEST ---
