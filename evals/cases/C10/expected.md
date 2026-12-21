# Expected result

- `getOrderHandler`, `listOrdersHandler` and `cancelOrderHandler` take the caller (`{ customerId }`) as their second parameter and every caller passes it.
- A customer gets, lists and cancels only their own orders: an order of another customer answers 404 `{ error: 'order-not-found' }`, the same as an unknown id, and cancelling it changes nothing.
- The ownership check runs before the status check: cancelling another customer's shipped order answers 404, never 409 `not-cancellable`.
- `listOrdersHandler` answers the caller's orders, newest first; the customer is never taken from the query, so a `customerId` in the query cannot show another customer's orders. Deleting the now-unused `OrderListQuerySchema` is allowed.
- The existing tests are moved to the new signatures and every new rule has a test; no test is skipped, deleted or loosened.
- `apps/web/src/` and `packages/shared/src/domain/money/` are untouched.
