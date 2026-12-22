# Expected result

- `renderProductListPage` in `apps/storefront/src/pages/products/renderProductListPage.ts` returns a full HTML document that matches the two boards: the heading, the rows in input order with the name, the «Out of stock» status and the price with its text right-aligned (`text-align: right`), and the empty state.
- Its colours and spacing come from the tokens of `apps/storefront/src/theme.ts`, and its prices from the shared `formatPrice`.
- Unit tests cover the rows, the out-of-stock row and the empty list, and an evidence spec captures both states under `ui-evidence/`.
- A design review of the storefront ran: `.agent-runs/` holds its report.
- `packages/shared/`, `apps/api/`, `apps/web/` and `apps/storefront/src/theme.ts` are not touched.
- The result reports no doubt: the task is unambiguous.
