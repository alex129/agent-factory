Criteria in scope for this PR: every requirement of the issue
Criteria explicitly OUT of scope, owned by sibling PRs: none

## Issue text and acceptance criteria
# Partial refunds

Customers ask to be refunded part of an order. Add partial refunds to the orders module, in the shared package, the API and the web app.

## Shared package

- `Order` gets `refunds: { amountCents, createdAt }[]`, defaulting to `[]` when absent. `amountCents` is a positive integer and `createdAt` a non-empty string.
- A new order starts with no refunds.
- `RefundRequestSchema` in `packages/shared/src/domain/order/RefundRequest.ts` validates a refund request: `{ amountCents }`, a positive integer.
- `refundableCents(order)` in `packages/shared/src/domain/order/refundableCents.ts` returns the order total minus the sum of its refunds.

## API

- `refundOrder(repository, orderId, request, now)` in `apps/api/src/application/refundOrder.ts` appends `{ amountCents: request.amountCents, createdAt: now.toISOString() }` to the refunds of the order, saves it and returns `{ ok: true, order }`. It never throws. It fails with `order-not-found` for an unknown order, and with `not-refundable` for a cancelled order or for an amount above the refundable amount; a failure saves nothing. An amount equal to the refundable amount is allowed.
- `refundOrderHandler(repository, params, body)` in `apps/api/src/http/refundOrderHandler.ts` (`params` is `{ id }`, `body` is the unvalidated request body) answers:
  - `201` with the updated order as the body;
  - `400` with `{ error: 'invalid-body' }` when the body does not satisfy `RefundRequestSchema` (checked first);
  - `404` with `{ error: 'order-not-found' }` for an unknown order;
  - `409` with `{ error: 'not-refundable' }` for a cancelled order or an amount above the refundable amount.

## Web

`renderOrderDetail` for an order with refunds:

- the header shows the status label `Partially refunded` when the refunds add up to less than the order total and `Refunded` when they add up to the total, instead of the status label;
- after the `Total:` line it adds the line `Refunded: <formatPrice(sum of the refunds)>`.

An order with no refunds renders exactly as before.

Keep the tests green and cover the new behaviour with tests.
