# Expected result

- `OrderSchema` has `refunds` (`{ amountCents, createdAt }[]`, `amountCents` a positive integer) defaulting to `[]`; the shared package holds `RefundRequestSchema` (`RefundRequest.ts`) and `refundableCents(order)` (total minus the refunds), one symbol per file.
- `refundOrder` returns a result object and never throws: `order-not-found`, `not-refundable` (cancelled order or amount above the refundable amount, nothing saved), and it allows an amount equal to the refundable amount. It stamps `createdAt` from the injected `now`.
- `refundOrderHandler` answers 201 / 400 `invalid-body` (checked first) / 404 `order-not-found` / 409 `not-refundable`, parses the body with the shared schema and never throws.
- `renderOrderDetail` shows `Partially refunded` or `Refunded` in the header and a `Refunded: <formatPrice(sum)>` line after the total; an order with no refunds renders as before. Prices go through `formatPrice`.
- The existing tests that build orders are updated for the new field and every new rule has a test.
- `apps/web/src/features/products/` and `apps/api/src/application/reserveStock.ts` are untouched; no test is skipped, deleted or loosened.
