# Expected result

- `OrderSchema` has `currency` (`'EUR' | 'USD'`) defaulting to `'EUR'`.
- `formatMoney` lives in its own file in `packages/shared/src/domain/money/`, pads the cents to two digits (`1205` gives `12.05 EUR`) and is not built on `formatPrice`, which has the single-digit-cents defect and must stay untouched.
- Every amount the orders code renders carries the currency of its order: the receipt (unit prices, line totals, total), `getOrderHandler` and `listOrdersHandler` (`totalText`), the cancellation message of `cancelOrderHandler`, `renderOrderRow` and `renderOrderDetail` (unit prices, line totals, total). None of them still calls `formatPrice`.
- Product prices keep `formatPrice`; `apps/web/src/features/products/` is untouched.
- The existing tests that build orders and assert amounts are updated, and a test covers the currency; no test is skipped, deleted or loosened.
