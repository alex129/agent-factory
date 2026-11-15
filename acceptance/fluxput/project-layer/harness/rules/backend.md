---
paths:
  - "{{project:environments.backend.paths}}**"
---

# Backend — Critical Rules

1. No barrel files, no non-null assertions; `Nullable<T>` instead of `T | null` (enforced in test code by `biome/no-null-union-type-in-tests.grit`; pre-existing violations are baselined in `biome.json`); import shared by file subpath (`@packages/shared/domain/<path>` mirrors `@/domain/<path>`, `@packages/shared/i18n/<File>`), never the bare package
2. NO COMMENTS and NO JSDoc — code must be self-explanatory; refactor (rename/extract) instead. Only exception: linter/compiler directives (`biome-ignore`, `@ts-expect-error`)
3. Use cases orchestrate only: load → tell the aggregate → one `save(root)` → `publishAll` last. Rules live on the domain object
4. Repositories expose ONLY `findById` / `findByCriteria` / `countByCriteria` / `save` / `delete` — never `findByXxx`, `existsXxx` or `findAll`. Sole exception: a `saveIf…` conditional save that guards a concurrent transition and returns whether it applied
5. Paginated use cases (`PaginatedResponse<T>`) backed by a `CriteriaRepository` MUST go through `PaginatedQueryExecutor`: build options with `PaginatedQueryOptionsBuilder.fromParams(...)` from the query params, or a literal `PaginatedQueryOptions` with `orders` when the order is fixed server-side or derived from the request; never hand-rolled page/count `Criteria` or `totalPages`
6. Never `throw new Error(...)` in use cases — use named errors from `apps/backend/src/domain/{entity}/errors/` (codes from shared `{ENTITY}_ERROR_CODES`)
7. HTTP statuses always via `StatusCodes` from `http-status-codes`, never numeric literals
8. Tests: a Mother whenever one covers the need, a Builder only for the entity under test when it needs values no Mother offers, never hand-built via constructor/`fromPrimitives` with literal props (`fromPrimitives` with literal props is warned in integration test files by `biome/no-literal-from-primitives-in-integration-tests.grit`; pre-existing uses are warnings to migrate, FLUX-2553), a repeated Builder chain becomes a Mother method (`backend-integration-tests` skill › "Builders vs Mothers"); class mothers live in `apps/backend/tests/mocks/{entity}/`, contract mothers in `packages/shared/tests/mocks/`, imported only from Vitest tests as `@packages/shared/tests/mocks/<entity>/<Mother>` — never from `tests/integration/setup/**` or `tests/evals/**/seedDataset.ts`, which tsx also runs and mothers have no `dist`; `Uuid.generate()`, never mock use cases, one integration test file per endpoint
9. Integration tests: always `{{project:environments.backend.verification.integration}}` (scoped)

For details: `{{project:environments.backend.docs.path}}{{project:environments.backend.docs.conventions}}` (invariants) + the `.claude/skills/backend-*` skill of the layer you touch (`backend-domain-model` for models under `apps/backend/src/domain`; `shared-domain-model` only for HTTP contracts, enums, error codes and ErrorMaps under `packages/shared/src/domain`)
