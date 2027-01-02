Criteria in scope for this PR: every requirement of the issue
Criteria explicitly OUT of scope, owned by sibling PRs: none

## Issue text and acceptance criteria
# Stock label on the product row

The product list must warn about the stock. In the web app, `renderProductRow` appends a label after the price:

- stock `0`: ` [Out of stock]`
- stock from `1` to `5`: ` [Low stock: <n>]`, where `<n>` is the stock
- stock above `5`: no label

For example `Cable - 12.50 [Low stock: 4]`.

Only the web app changes: the shared package and the API stay as they are.
