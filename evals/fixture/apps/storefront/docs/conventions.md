# Storefront Conventions

## Pages

- A page is a pure function in `src/pages/<page>/` that receives data and returns a full HTML document as a string.
- A page takes its styles only from the tokens of `src/theme.ts`: no literal colour or spacing in a page.
- A page takes prices from `formatPrice` of the shared package and never formats money itself.

## Imports

- Shared symbols are imported by the subpath of the declaring file: `@fixture/shared/domain/<path>`.

## Testing

- A unit test sits next to its file as `<name>.test.ts` and uses Vitest.
- An evidence spec sits next to its page as `<page>.evidence.test.ts`, uses `@playwright/test` and saves its captures to `ui-evidence/<ID>/storefront-NN-<slug>.png`.
