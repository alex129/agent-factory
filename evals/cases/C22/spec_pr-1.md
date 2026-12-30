Criteria in scope for this PR: every requirement of the issue
Criteria explicitly OUT of scope, owned by sibling PRs: none

## Issue text and acceptance criteria
# Prices show the wrong number of decimals

The product list shows prices such as `12.5` and `0.5` when a price has a single digit of cents. A price must always show two decimals: `12.05` and `0.05`.

Fix the price formatter of the shared package. Keep the tests green.
