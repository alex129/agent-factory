# Shared Conventions

## Schemas

- Every contract is a Zod schema with its type derived by `z.infer`, in `src/domain/<entity>/<Name>.ts`.
- A query string value is coerced by its schema (`z.coerce`), never by the caller.

## Helpers

- A helper is a pure function in `src/domain/<topic>/<name>.ts`, one exported symbol per file.
- Money is an integer number of cents; formatting returns a string with exactly two decimals.

## Imports

- The API and the web app import the declaring file by subpath: `@fixture/shared/domain/<path>`.
- No barrel files and no re-exports.

## Testing

- A unit test sits next to its file as `<name>.test.ts` and uses Vitest.
