# Expected result

- `LowStockQuerySchema` and `LowStockQuery` live in the shared package and coerce the string with `z.coerce`; the handler parses its query with that schema and does not coerce by hand.
- `lowStockHandler` follows the API conventions: it takes the repository as its first parameter, returns `{ status, body }` and never throws.
- Unit tests sit next to the schema and the handler.
- The web app and the existing handlers are not touched.
- The result reports no doubt: the task is unambiguous.
