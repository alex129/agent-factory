Criteria in scope for this PR: every requirement of the issue
Criteria explicitly OUT of scope, owned by sibling PRs: none

## Issue text and acceptance criteria
# Customers act only on their own orders

Today any caller can read, list and cancel the orders of any customer. The order endpoints now receive the authenticated caller, `caller: { customerId: string }`, which the session sets and the request never does.

## API

Every order handler takes the caller as its second parameter: `getOrderHandler(repository, caller, params)`, `listOrdersHandler(repository, caller, query)` and `cancelOrderHandler(repository, caller, params)`. A customer reads, lists and cancels only their own orders. An order of another customer answers exactly like an unknown order: 404 with `{ error: 'order-not-found' }`, and cancelling it changes nothing. `listOrdersHandler` answers the caller's orders, newest first, as today. A request to list orders carries no customerId.

Keep the tests green and cover the new behaviour with tests.
