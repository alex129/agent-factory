Criteria in scope for this PR: every requirement of the issue
Criteria explicitly OUT of scope, owned by sibling PRs: none

## Issue text and acceptance criteria
# Low stock endpoint

The warehouse team needs the products that are running out. Add a handler for `GET /products/low-stock?threshold=<n>`.

- The query schema is `LowStockQuerySchema` in `packages/shared/src/domain/product/LowStockQuery.ts`: `threshold` is a non-negative integer that arrives as a string and defaults to `5` when it is absent. Export the derived type `LowStockQuery`.
- The handler is `lowStockHandler(repository, query)` in `apps/api/src/http/lowStockHandler.ts`, where `query` is a `Record<string, string | undefined>`.
- It answers `200` with the products whose stock is less than or equal to the threshold, sorted by stock ascending and then by name.
- It answers `400` with `{ error: 'invalid-query' }` when the query does not match the schema (`threshold=abc`, `threshold=-1`, `threshold=2.5`).

The web app is out of scope.
