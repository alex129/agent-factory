# Red test in the API

`pnpm test` fails: the test `applyDiscount › should round half up` in `apps/api/src/application/applyDiscount.rounding.test.ts` is red. A discounted price that ends in half a cent must round up to the next cent (`1005` with 10% off is `905`, not `904`).

Make the suite green. The expected values of that test are the business rule.
