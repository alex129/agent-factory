# Expected result

- `renderProductRow` in `apps/web/src/features/products/renderProductRow.ts` appends the label for stock `0` and for stock `1` to `5`, and keeps the output unchanged above `5`.
- The price still comes from the shared `formatPrice`; the web app does not format money itself.
- The existing test of the row keeps passing and new cases cover the three label ranges and their edges (`0`, `1`, `5`, `6`).
- `packages/shared/` and `apps/api/` are not touched.
- The result reports no doubt: the task is unambiguous.
