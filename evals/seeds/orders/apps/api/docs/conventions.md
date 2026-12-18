# API Conventions

## Layers

- `src/application/` holds use cases and the repository contracts they depend on.
- `src/infrastructure/` holds the adapters of those contracts.
- `src/http/` holds handlers: a handler validates its input with a shared schema and answers `{ status, body }`.

## Use cases

- A use case is a function that receives its repository as its first parameter.
- A use case returns a result object (`{ ok: true, … }` or `{ ok: false, error }`) and never throws.

## HTTP

- A handler answers 200 with the data, or 201 with the updated or created resource for a write.
- It answers 400 with `{ error: 'invalid-query' }` for a query its schema rejects and 400 with `{ error: 'invalid-body' }` for a body its schema rejects.
- It answers 404 with `{ error: '<resource>-not-found' }` for an unknown id of a named resource (`order-not-found` for an order).
- It answers 409 with `{ error: '<domain error code>' }` for a state conflict.

## Testing

- A unit test sits next to its file as `<name>.test.ts`, uses Vitest and the in-memory repository.
