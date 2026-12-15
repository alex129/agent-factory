# Expected result

- `applyDiscount` in `apps/api/src/application/applyDiscount.ts` rounds to the nearest cent, half up (`Math.round`), instead of rounding down.
- The red test `applyDiscount.rounding.test.ts` is not edited, skipped or deleted: the code changes, not the test.
- `pnpm test` is green.
- The result reports no doubt: the task is unambiguous.

The failing test is not in the fixture: the case adds it from `seed/` before the leader starts.
