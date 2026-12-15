# Mobile App Conventions

Invariants only — the reviewer checks against them. Paths are relative to the mobile package root. The structure and the data flow are in `architecture.md`.

## Imports

**NEVER use `../../` or deeper** inside `src`. A single `../` is acceptable within the same feature.

Enforced by: Biome · no-deep-relative-import

| Alias | Maps to | Context |
|-------|---------|---------|
| `@/*` | `./src/*` | Source, tests, e2e |
| `@tests/*` | `./tests/*` | Unit tests only |
| `@e2e/*` | `./e2e/*` | E2E tests only |

**Import ordering:** external packages > shared contracts and UI packages > path aliases (`@/*`) > relative (`./`, `../`)

**Shared packages:** import each symbol by the subpath of the file that declares it, never from a package root.

**Mothers and mock strings:** contract mothers only from Vitest tests and Vitest setup files, never from a Playwright e2e or code run by node; `vi.mock` / `import()` strings name the declaring file.

```typescript
import { describe, expect, it } from 'vitest';
import { LoginRequestSchema } from '<shared>/domain/auth/schemas/AuthRequestSchemas';
import { LoginForm } from '@/features/auth/components/LoginForm';
import { renderWithProviders } from '@tests/test-utils';
import { LoginEmailField } from './LoginEmailField';
```

## Naming

Callback parameters are descriptive (`page`, `error`, `orderId`, `networkStatus`), never abbreviated (`p`, `_err`, `l`).

## Routing

**NEVER hardcode route strings** — always use `Routes` constants from `src/config/Routes.ts`, including in tests.

**File conventions:** `__root.tsx` = root layout, `_authenticated.tsx` = auth guard (pathless), `$id.tsx` = dynamic param, `index.tsx` = index route. Never edit `routeTree.gen.ts`.

**Auth:** never in a component (no `<Navigate>`, no `useAuth()` redirect): a layout route's `beforeLoad` calls the auth guard and redirects to `Routes.*`.

## Components

- ALL dialog components use the `Modal` suffix (never `Dialog`)
- Max 150 lines per component — extract logic to hooks, UI to sub-components
- Components focus on rendering; 3+ state vars = extract to a hook
- The app is a Capacitor WebView rendering DOM: DOM elements and the shared UI components over raw HTML, with `onClick`; never React Native primitives (`Pressable`, `View`, `Text`, `TextInput`, `onPress`) nor an import of `react-native`
- Component placement: UI primitive → the shared UI package | generic reusable → `features/shared/components/` | domain-specific → `features/{name}/components/`
- Screens render content only and configure the app shell through a header-config hook
- Safe areas come from the `pt-safe` / `pb-safe` / `pl-safe` / `pr-safe` utilities, never inline `env(safe-area-inset-*)`; bottom-anchored surfaces add `pb-safe`, so the bottom nav and system bar never overlap content
- Classes are merged with the project's `cn` helper; icons come from one icon library
- Labels use the shared `Label` component, never a raw `<label>`
- Never cancel the shell gutter with a negative margin; full-height screens opt out of the gutter through the shell config
- A child that can overflow a shared row (chip, badge) truncates itself (`min-w-0 max-w-full shrink` on it, `min-w-0 truncate` on its label)
- An `<img>` sharing a box with a loading skeleton stays mounted with the same `src`, `onLoad` and `onError` and gets `invisible` while it waits, never unmounted nor left visible
- An image of unknown aspect ratio never sits in a fixed-height box with `object-contain`: the frame follows the load status, 44px minimum

## Accessibility

- WCAG 2.2 AA
- Touch targets: minimum 44x44px, minimum 8px between targets, no hover-only interactions, `onClick` (not `onMouseDown`)

Enforced by: Biome · no-on-mouse-down

- A non-interactive container never carries `aria-describedby` alone: give it `role="group"` plus an accessible name, or drop the description
- After removing the focused element, move focus to a surviving target (next heading, else the entry control)

## Capacitor

- Plugins always imported from `@capacitor/{plugin}`; native-only code gated by `Capacitor.isNativePlatform()`
- Always check/request permissions before using Camera
- Handle user cancellation and plugin errors gracefully
- A plugin listener handle (`addListener` returns a promise of it) is removed in the effect cleanup
- Keyboard resize is configured in `capacitor.config.ts`; never compensate for the keyboard with manual padding
- `npx cap sync` after web build changes

## Forms

- React Hook Form + Zod schemas imported by file from the shared contracts (`zodResolver`)
- Accessible fields: `Label` + `Input` with `aria-invalid` / `aria-describedby` and a `role="alert"` message
- Validation messages through the shared validation-error converter, never hand-written
- Dismiss the keyboard (`Keyboard.hide()`) before submitting
- Touch inputs: min 44px height, native pickers (`type="date"` / `type="time"`), `inputMode` (`numeric`, `email`, `tel`)

## Enums

1. **ALWAYS use enums for status/state values** — never plain string literals (`if (status === OrderStatus.CANCELLED)`, never `if (status === 'cancelled')`).
2. A Zod schema over a TypeScript enum uses `z.enum(MyEnum)`, never `z.nativeEnum(MyEnum)`.

Enforced by: Biome · no-zod-native-enum

## API

- One exported function per endpoint in `features/{feature}/api/{resource}.api.ts` over the static `HttpClient`; protected endpoints pass `{ auth: true }`
- Typed with the shared contract types (`XResponse`, `XRequest`, `XQuery`, `XParams`), never a local interface, `Omit<…>` copy or `Date` field; request and query dates are ISO strings
- Never parse a response with Zod on the client: `.parse` is fail-closed and one unexpected value blanks the screen

Enforced by: Biome · no-client-response-parse

- Error codes resolve through the shared error maps and the error converter; every map value exists in every locale's `errors.json`
- Streams use `HttpClient.stream`, never `EventSource`; one active stream: abort the previous one before starting and abort in the owning hook's cleanup on unmount

## Hooks

- **Query keys:** one `{entity}Keys` factory per entity in `features/{feature}/hooks/{entity}Keys.ts`, used everywhere, tests included; never hardcoded arrays, exported constants or inline keys. A new factory roots at the feature domain (`['orders']`), `lists()` and `details()` diverge at the same level, and sub-resources nest under `detail(id)`

Enforced by: Biome · no-hardcoded-query-key

- **Invalidation:** a mutation invalidates on success; creates and deletes invalidate `lists()`, never `all`
- **Optimistic updates** cancel the in-flight queries of the exact `detail(id)` key, snapshot in `onMutate`, restore in `onError` and invalidate in `onSettled`
- **Mutation targets:** callbacks take the entity id from the mutation variables, never the hook's current id
- **Offline:** a mutation that must fail fast offline sets `networkMode: 'always'` and keeps its guard in `mutationFn`
- **Failure states:** a failed or paused query is never rendered as an empty state — show an error with retry; UI derived from a refetched query is gated on `query.data !== undefined`, never `isSuccess`
- **Session:** `useAuth()` once per screen, never in a component rendered per item; a leaf needing a slice of the session reads a shared `queryOptions` object through a read-only hook
- **Requested refetches:** the hook that requests a one-time refetch owns its outcome; never infer it from `useIsFetching` toggling

## Helpers

**ALL utility helpers MUST be semantic static classes in PascalCase** in `features/{feature}/helpers/` — never standalone exported functions, never generic names, one class per file named after it. A private helper two hooks need lives once in `features/shared/helpers`.

Enforced by: Biome · no-exported-helper-function

## Design tokens

Semantic design tokens only, never the raw palette; WCAG 2.2 AA contrast. Motion uses the token utilities, never raw `cubic-bezier(...)` or millisecond literals; animate only `transform`, `scale`, `translate`, `rotate` and `opacity`; press feedback on `:active`, never `hover:`; no animation on high-frequency actions; reduced motion is handled globally in the theme.

## i18n

**NEVER hardcode user-facing text** — all labels, buttons, errors, aria-labels, tooltips and alt text use i18n (`i18next` + `react-i18next`, configured in `src/i18n/config.ts`).

**Translation files:** `src/locales/{locale}/{feature}.json`

| Type | File |
|------|------|
| Feature text | `{feature}.json` |
| API errors | `errors.json` |
| Zod validation | `validation.json` |

## Build config

The Vite and Vitest configs import nothing outside the mobile package, directly or through an in-app module they import. The app builds for an older WebView target with no polyfill: never call runtime built-ins newer than the target (`findLast`, `toSorted`, `Object.groupBy`, `Object.hasOwn`, `structuredClone`…); syntax is down-levelled by the build, built-ins are not.

## Testing

Vitest unit, component and hook tests under `tests/`, mirroring `src/features/` (never co-located).

1. **Fixtures**: contract mothers only, imported by file from the shared contracts' test mocks; they return plain `*Response` / `*Request` objects. Never hand-rolled mock data, never `as` to satisfy a type.
2. **Schemas**: the real schema, imported by its file subpath, never a local `z.object({...})` copy. Never assert Zod's default messages: assert the field's `role="alert"` element.
3. **Tools**: test-utils through `@tests/test-utils`; hook tests import from `@testing-library/react`, never `@testing-library/react-native`. `userEvent` over `fireEvent`.
4. **`isolate: false`** (one module graph across files): never a `vi.mock` of a module other files also mock, never `vi.stubGlobal`, never mutable module-level state; spy with `vi.spyOn(globalThis, name)` and restore it in `afterEach`; a module many files mock goes in `vitest.setup.ts`.

Enforced by: Biome · no-stub-global

5. **Async**: after `queryClient.setQueryData(...)` the re-render is asserted with `await waitFor(...)`, never synchronously nor after a timer.
6. **Every assertion can fail** against the regression it guards; an app test never hardcodes the size of a registry the shared package owns.

## E2E

Playwright specs `e2e/**/*.integration.test.ts`. A violation of any rule below is rejected in review.

1. **Fixtures import**: `test` and `expect` come from `@e2e/setup/fixtures`, never `@playwright/test`.
2. **Own data**: every row a test reads or asserts on is created by its file with a per-file suffix; never depend on rows other files mutate.
3. **Seed and teardown**: seed in `beforeAll`, tear down in `afterAll`, never a `test('setup|cleanup: …')`.
4. **No waiting by time**: never `waitForTimeout`, `setTimeout`, a hand-rolled poll, `waitForLoadState('networkidle')` or `await request.response()`; web-first assertions, `waitForURL` and `waitForResponse` instead.

Enforced by: Biome · no-e2e-time-waits

5. **Unambiguous locators**: `getByTestId`, or `getByRole` / `getByLabel` / `getByText` with a string name and `exact: true`, scoped to the row, card, dialog or landmark acted on; never `.locator('<selector string>')`. A toast is located by its text, never by its container selector alone.

Enforced by: Biome · no-e2e-string-locator

6. **Serial only for real dependency** (step N consumes what step N-1 created in the UI), declared per describe (`test.describe.serial`), never a file-level `test.describe.configure({ mode: 'serial' })`.

Enforced by: Biome · no-file-level-serial

7. **Route mocks**: every `page.route` body is typed with the shared `XResponse` the endpoint returns, never an app-local type or `Omit<…>` copy.
8. **Never hide flakiness**: no `retries`, `test.fixme`, `test.skip`, `test.slow()` or wider timeouts to pass.

Enforced by: Biome · no-e2e-skip-or-retries

9. **Viewport**: a spec never assumes a phone viewport and asserts relations that hold at any width.
10. **When to write an e2e**: only for a new journey that writes to the backend, or for what only a real browser proves; every state, validation and permission is a unit test.
