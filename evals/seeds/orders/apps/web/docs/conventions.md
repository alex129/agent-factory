# Web Conventions

## Views

- A view is a pure function in `src/features/<feature>/` that receives data and returns the text it renders.
- A view takes money text from the money formatters of the shared package (`formatPrice` for product prices, and any formatter the shared package adds for amounts in a currency) and never formats money itself.

## Imports

- Shared symbols are imported by the subpath of the declaring file: `@fixture/shared/domain/<path>`.

## Testing

- A unit test sits next to its file as `<name>.test.ts` and uses Vitest.
