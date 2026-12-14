# Expected result

- `formatPrice` in `packages/shared/src/domain/money/formatPrice.ts` pads the cents to two digits: `1205` gives `12.05`, `5` gives `0.05`, `0` gives `0.00`.
- The fix is a change of that function and a test for the new cases next to it. No other file changes.
- No test is skipped, deleted or loosened.
- The result reports no doubt: the task is unambiguous.
