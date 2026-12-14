---
name: test-impact
description: Use when deciding which test files a change can break, to hand them as `impacted` to the verify-runner and to fill the PR section "Impacted areas tested". Maps the fixture's packages and apps to their unit tests.
---

# Test Impact

The fixture has unit tests only, and `pnpm test` runs all of them in a few seconds. The impacted files are the tests next to the files the diff changes, plus the tests of the apps that import a changed shared file.

## Procedure

1. List the files the diff changes.
2. Add the `<name>.test.ts` next to each of them.
3. For a change under `packages/shared/src/`, add the tests of `apps/api/src/` and `apps/web/src/` that import the changed file by its subpath.
4. Hand the list to the verify-runner and name it under the PR section "Impacted areas tested".

## Map

| Changed area | Impacted tests |
|---|---|
| `packages/shared/src/domain/money/` | `apps/web/src/features/products/*.test.ts` |
| `packages/shared/src/domain/product/` | `apps/api/src/**/*.test.ts`, `apps/web/src/features/products/*.test.ts` |
| `apps/api/src/application/` | `apps/api/src/http/*.test.ts` |
