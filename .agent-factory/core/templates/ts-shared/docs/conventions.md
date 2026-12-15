# Conventions (Shared Package)

The package holds the HTTP contracts, enums, error codes and pure helpers the backend and the frontends share. Paths are relative to the shared package root.

## Nullable in Contracts

Every optional field of an HTTP contract, in responses and in create AND update requests, is `.nullable().optional()` (either order) and its value is `null`, never `undefined`, when absent; a form sends an emptied input as `null`.

## Proxy Request Schemas

Schemas for requests the server forwards to a paid external API MUST bound every string with `.max()` (and a `regex` for ids that enter a URL path); export the limit constants so adapters and tests reuse them.

## HTTP Contracts

Every HTTP contract is ONE Zod schema in `src/domain/{entity}/schemas/` with a derived type of the same name minus `Schema`. NEVER hand-write an interface for an HTTP body, query, params or response.

1. **Contracts are self-contained.** A contract schema is a standalone `z.object` that may compose or `.extend` other contract schemas, and NEVER imports, `.extend`s or embeds — directly or transitively — anything from the backend (entities, value objects, `Props`, events, builders). There is no bare `{Entity}Schema` in shared. A constant a contract needs comes from its own contract-side file.
2. **Suffixes at route level.** `…ResponseSchema`, `Paginated…ResponseSchema`, `…ListResponseSchema` (arrays), `…RequestSchema`, `…QuerySchema`, `…ParamsSchema`. Types: `XResponse` / `XParams` = `z.infer`; `XRequest` / `XQuery` = `z.input` (a `.default()` field stays optional for the caller), never `Partial<z.infer<…>>`. Nested fragments (`…ItemSchema`, `…EntrySchema`, `…PayloadSchema`) keep a descriptive name.
3. **Dates are ISO strings in both directions.** Responses `z.iso.datetime()` (`z.iso.date()` for a date without time); requests and queries the same, with NO `.transform()` to `Date` and NO `z.coerce.date()`, so `z.input` equals `z.output` and a form and its API function share one type. `z.date()` and a `.transform()` that builds a `Date` are rejected inside `src/domain/**`. The backend converts to `Date` inside the use case and emits `toISOString()`.

Enforced by: Biome · no-date-in-contract

4. **Query coercion keeps the input type.** Numbers and booleans in a querystring use a shared `QueryCoercion.number()` / `QueryCoercion.boolean()`, never `z.coerce.number()` / `z.coerce.boolean()` (`"false"` coerces to `true`). Paginated queries extend a shared `PaginationQuerySchema`.
5. **Paginated responses** are `PaginatedResponseSchema.of(itemSchema)`, never a hand-copied `{ data, pagination }` object.
6. **Restricted views** derive from the base contract once in shared (`RestrictedOrderResponseSchema = OrderResponseSchema.omit({ field: true })`); apps never write a local `Omit<…>` or `.omit(…)` copy.
7. **Bulk requests are bounded.** Every `Bulk…RequestSchema` carries `ids: z.array(z.uuid()).nonempty().max(MAX_PAGE_SIZE)`; test max accepted and max+1 rejected.
8. **A body derived from a query keeps its bounds.** A JSON-body schema built from a query-string schema (`.extend()` / `.pick()`) loses the URL-length bound: re-bound every inherited free-text, list and record field with `.max()` and test max accepted, max+1 rejected.
9. **Nested value-object collections** embed the value object's response schema, never its `Props`; a non-empty collection uses `.min(1)`, never `.nonempty()` (it infers a tuple, not `T[]`).
10. **Numbers mirror their column.** A field backed by a `Float` / `DOUBLE PRECISION` column is `z.number()` (with `.positive()` when it applies), never `.int()`. Check the column type instead of copying a sibling field.
11. **Named domain errors stay reachable.** When the spec names a domain error for an invalid request value, the request schema keeps that field permissive and the domain throws the named error: a route-level `.max()`, `.refine()` or `z.enum()` answers a generic 400 instead.
12. **Enums are `z.enum(EnumName)`**, never `z.nativeEnum`.

Enforced by: Biome · no-zod-native-enum

## Error Codes and ErrorMaps

1. **The wire contract is the code string** (`error.code`, equal to the backend class name and never changed). Shared holds the constants (`{entity}/errors/{Entity}ErrorCodes.ts`, `{ENTITY}_ERROR_CODES`), the maps and the registry.
2. **Every constants file joins the `ApiErrorCode` union.**
3. **An ErrorMap is keyed by constants**, never by a literal or an imported class, is checked with `satisfies Partial<Record<ApiErrorCode, string>>` so an unknown key fails the type check, and is exported widened to `Readonly<Record<string, string>>`.
4. **Every map is registered in `ALL_ERROR_MAPS`**; the frontends' translation-coverage tests iterate it, so every value exists in every locale.
5. **Lookups go through the shared error converter**: a code resolves through the entity map, then the common map, then `'generic'`.
6. **Frontends compare codes** with the converter's `getErrorCode(error) === {ENTITY}_ERROR_CODES.X`, never a literal nor `instanceof` a class.

## Package Surface: Imports by File Subpath

1. **No barrel, no root entry.** The package has no `index.ts` anywhere, no `"."` export and no `main`; `package.json` `exports` exposes non-overlapping wildcards per top-level folder, each with a source condition first and the built `types` / `default` after. Never add a catch-all `./*` or a pattern that overlaps another.
2. **Consumers import the declaring file.** The specifier is extensionless (`<shared>/domain/shared/value-objects/Uuid`). A new file needs no export line.
3. **Relative imports inside the package.** Files under `src/**` and `tests/mocks/**` import each other by relative path, never the `@/` alias, so the sources resolve identically for any consumer reading the source condition. The package's own tests may use the `@/` alias: no consumer resolves them.

Enforced by: Biome · no-alias-import

4. **No import-time side effects.** The package declares `"sideEffects": false`; a module only declares, it never runs code when imported.
5. **Mothers stay out of production.** The test mocks may be imported only from Vitest tests and Vitest setup files, never from Playwright e2e or code run by node.
6. **A guard test sits next to the code it asserts.**

## Mothers and the Shared Build

`tests/mocks/**` holds contract mothers only (plain objects: `*ResponseMother`, `*RequestMother`); class mothers live in the backend. Enum and contract changes MUST update the contract mothers in the same change. Mothers are never in `dist`.

A test of a contract schema (rejects a `Date` in an ISO field, a missing field, a negative count) lives in the shared package and is built on contract mothers, never on a class mother.

## Value Object Folders

Shared holds only the few value objects a contract must reach (an id type, a URL type); a plain enum or constant lives at its feature root, never under `value-objects/`. Every other value object lives in the backend domain.

## Static Helper Classes

**Utility logic MUST be encapsulated in static helper classes, never exported as plain functions.**

Enforced by: Biome · no-exported-helper-function

Static helper classes provide a clear namespace, prevent accidental instantiation, and keep the codebase consistent. Every helper class follows the same structure.

### Rules

1. Each class MUST have a **single responsibility** (e.g. normalizing text, converting errors)
2. Use a **semantic PascalCase name** that explains what the class does (e.g. `TextNormalizer`, `ApiErrorConverter`)
3. Include `private constructor() {}` to **prevent instantiation**
4. All methods MUST be `static`
5. Each helper class MUST have its own **unit tests** in the mirrored test directory
6. One class per file, the file named after the class; a handful of methods (1–5); pure methods preferred; never generic names (`Utils`, `Helpers`, `Misc`)

This rule is canonical for every environment: web and mobile helpers follow it too.

### Derived display values

A value several surfaces derive from an entity (a display name, a label with its serial) is derived by ONE static helper in `src/domain/{entity}/`. Backend code that holds the domain object asks the object and never passes it to the helper; only JSON clients call the helper, each with its own translated fallback. No surface rebuilds the label, and a unit test pins each delegation.
