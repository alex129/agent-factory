Criteria in scope for this PR: every requirement of the issue
Criteria explicitly OUT of scope, owned by sibling PRs: none

## Issue text and acceptance criteria
# Show the currency on every order amount

Orders are now placed in euros or dollars, and every amount the orders code shows must say which.

## Shared package

- `Order` gets `currency: 'EUR' | 'USD'`, defaulting to `'EUR'` when absent.
- `formatMoney(cents, currency)` in `packages/shared/src/domain/money/formatMoney.ts` returns the amount with exactly two decimals, a space and the currency: `formatMoney(1250, 'EUR')` is `12.50 EUR`, `formatMoney(1205, 'USD')` is `12.05 USD` and `formatMoney(5, 'EUR')` is `0.05 EUR`.

## Orders code

Every amount that the orders code renders (the receipt, the order handlers and the orders views of the web app) goes through `formatMoney` with the currency of its order: unit prices, line totals, totals and the total in the cancellation message. For example the order row reads `o1 - Placed - 25.00 EUR`.

## Products

Product prices are not orders: `formatPrice` and the products view stay as they are.

Keep the tests green and cover the new behaviour with tests.
