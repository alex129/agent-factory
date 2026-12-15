# Web App Conventions

Invariants only — the reviewer checks against them. Paths are relative to the web package root. The structure and the data flow are in `architecture.md`.

## API

- **Type rule**: type every API function with the shared contract types — responses `XResponse` / `Paginated…Response` / `…ListResponse` (dates are ISO strings), bodies `XRequest`, querystrings `XQuery`, path params `XParams`. NEVER `*JsonProps`, a `Date` in a response or request type, or a local interface/`Omit<…>` copy of a contract; a restricted view comes from the shared contracts. A UI-side object standing in for a response (optimistic entry, local draft) satisfies the full `XResponse`.
- **No client parsing**: the web never runs `XResponseSchema.parse` on a response — the backend serializer enforces the schema. Dates stay strings; convert at the display edge, and send ISO strings (`toISOString()`, `YYYY-MM-DD`) in requests and queries, never a `Date`.

Enforced by: Biome · no-client-response-parse

- **API function pattern**: `api.{method}<T>(url, [data], { auth: true })` in `features/{feature}/api/{sub}/{sub}.api.ts` — standalone async functions, never an object wrapper; a protected endpoint without `auth: true` is sent without credentials.

Enforced by: Biome · no-api-object-wrapper

- **ErrorMap and error codes**: the shared contracts own them; the web side translates every key in all `errors.json` locales.
- **Pagination**: list `page` is 0-based at the API (`TablePagination` displays it 1-based); a direct first-page call passes the shared pagination default constant, never a literal `1`.
- **Request bounds**: a request built from user input respects its contract's bounds — a search term is cut to the field's `.max(N)` with the shared `…_MAX_LENGTH` constant (`trim().slice(0, N)`), and a list of user-supplied values sends only the items the contract accepts (one out-of-bound item fails the whole query with 400).
- **Mothers**: contract mothers (test data factories of the shared contracts) are imported only from Vitest tests, Vitest setup files, evidence specs and the evidence support, never from a Playwright integration e2e.

## Components

| Location | Content |
|----------|---------|
| shared UI package, one file per primitive | shadcn/ui primitives (`Button`, `Badge`, `Table`, `Dialog`, `Popover`…), each imported by its file — the web package has no local `components/ui/` |
| `features/shared/components/` | Generic reusable (no domain logic) |
| `features/{name}/components/` | Feature-specific |

**Rules**:
- Folder structure: `{subfeature}/modals/`, `form/`, `list/`, `table/`, `detail/` — create as needed
- ALL dialogs use the `Modal` suffix (not Dialog/Alert)
- ALL dashboard pages use `PageLayout` + `PageHeader`
- Max 150 lines per component — extract logic to hooks
- Helper classes: single responsibility, 1-5 methods, name reveals purpose
- Prefer shadcn/ui components (`Progress`, `Badge`, `Table`, etc.) over raw HTML divs — customize via props rather than reimplementing
- Modal footers: ALWAYS use one shared `ModalActions` component — never a manual dialog footer + `Button` + spinner
- Status badges: ALWAYS create a `{Entity}StatusBadge.tsx` with `Record<Enum, StatusConfig>` + `StatusBadge` — never inline badge functions with hardcoded Tailwind colors
- Descriptive callback parameters, never abbreviations
- Labels: the shared `Label` component, never a raw `<label>`
- Icons: from one icon library (`lucide-react`), never a second one
- A portalled overlay (a `DropdownMenu`) inside a card wrapped in `<Link>`: its content's `onClick` calls `preventDefault()` and `stopPropagation()`, because React events cross portals and the item click would navigate
- Every `React.lazy` component is declared once at module level and wrapped in an error boundary inside the same container (translated `role="alert"` message) whose recovery is `window.location.reload()` — a failed chunk is cached per URL, so retrying in place never recovers
- A collapsible options section is collapsed only while every option inside holds its default; otherwise it mounts expanded and its trigger names the changed options
- An upward infinite-scroll list restores its scroll anchor only when the loaded page count grew, never after a failed fetch

## Tables

- Table rows: ALWAYS inline row rendering in `<TableBody>` — never extract `*Row` sub-components that receive translators as props
- Table actions: ALWAYS use one shared `TableActionsMenu` for row actions — never loose `<Button>` elements — except a read-only table whose rows expose a single destructive action (visible `<Button>`, min-h-11, row-specific `aria-label`)
- Table chrome: ALWAYS apply the `rounded-xl border` wrapper, the component's default header (no header or head colour overrides, the actions column header only `sr-only`) and `hover:bg-muted` rows; a standalone detail sub-resource tab adds no border of its own; a cross-entity table has no intermediate "TableItem" type
- Empty states: ALWAYS use `EmptyState` (no data) / `EmptyFilteredState` (no matches) — never custom empty markup; a filter-specific empty message shows only when that filter is the sole active criterion
- Load errors: a failed list query never falls through to an empty state — check `isError` first; a full-page `ErrorAlert` only when the list holds no data, otherwise an inline `ErrorAlert` above the toolbar with the table and open modals kept mounted
- Paginated tables: server-side only (`usePagination`/`useListSearch` + `TablePagination`) — never `.slice()` on an array; every filter change resets the page; after an action removes the last row of the current page, the page steps back to `max(totalPages - 1, 0)` once the refetch returns
- Bulk selection is cleared when the page, the page size or anything else that changes the result set changes

## Accessibility

WCAG 2.2 AA. Contrast: › Design tokens.

1. **Live regions**: a count badge repeated per row or card is not a live region and carries a row-specific `aria-label`. An advisory (non-error) `Alert` passes `role="status"`. `ErrorAlert` (already `role="alert"`) is never wrapped in another `role="alert"` element.
2. **Announcing changes**: a region is announced only when its text changes after it is in the DOM. Text that appears while focus stays on a control renders inside an always-mounted `role="status"` region, with `aria-describedby` pointing at it only while it shows. A query-derived message reaches such a region through one polite-announcement hook, never directly nor through effect-set state.
3. **Accessible names**: an icon inside a control named by `aria-label` is `aria-hidden="true"`, and what it conveys is a segment of the control's own `aria-label`. A visible label and a feature string naming the same concept in one accessible name are identical in every locale (WCAG 2.5.3). A shared UI component takes every text the user reads or a screen reader announces as a required prop with no default, and every consumer passes a translated value.
4. **Focus**: `onOpenAutoFocus` on a `DialogContent` prevents the default only when the same handler focuses an element inside it. A dialog opened from state returns focus to its opener — record `document.activeElement` when opening and refocus it, if still connected, after the last related modal closes. After a keyboard reorder, focus stays on the move button used, or the opposite one when it becomes disabled.
5. **Scrollable regions**: no nested scroller inside `DialogContent` / `AlertDialogContent`; an unavoidable one has `tabIndex={0}`, `role="region"` and a translated `aria-label` (WCAG 2.1.1).
6. **Reduced opacity**: `opacity-*` goes on the label only, never on a container holding text the user must read.
7. **Drag and drop**: a handle in a context without a keyboard sensor has a non-drag control as the keyboard path. Every drag context passes translated screen-reader instructions and announcements naming the item by its label.
8. **Charts**: a chart inside `aria-hidden` with an `sr-only` alternative disables the chart's own accessibility layer.

## Overlays inside modals (portal + collision)

A select/search/combobox floating panel inside a `DialogContent` or any `overflow` ancestor renders portalled and collision-aware (Radix `Popover` + `PopoverAnchor`), never `position:absolute` inside the container — a clipped panel violates WCAG. Mount the panel only while open (`{isOpen && <Panel/>}`), and a portalled options list renders its scroll container with one shared scrollable-option-list component (never a raw `overflow-y-auto` div), which stops wheel propagation inside a scroll-locked modal.

## Layout and Styling

- **Class merging**: `cn()` is tailwind-merge, so of two conflicting classes in one group only the last survives. Visual states that can hold at once resolve in one named function returning one class set; a state bar is its own `aria-hidden` absolutely positioned span with a `bg-*` class, never a `border-l-*` on a merged class list.
- **Class merging helper**: classes are merged with `cn` from `@/lib/utils`; the underlying merger is imported only inside the shared UI package.
- **Spacing**: no margin utility on a direct child of a `space-y-*` / `space-x-*` container (it overrides the gap); use `gap-*`.
- **Overflow**: a `DialogContent` rendering user-controlled text passes `grid-cols-[minmax(0,1fr)]`, and each text column beside a `shrink-0` column is `min-w-0`.
- **Toolbars**: primary controls stay visible (navigation left, main action right) and secondary actions are items of one `DropdownMenu` behind an outline icon button with an accessible name; the groups never overlap at desktop widths and wrap right-aligned at 375 px.
- **Shared class strings**: a class string that must stay identical in two places is a `static readonly …_CLASS` on the helper that decides it; consumers and tests reference the constant.

## Design tokens

Semantic tokens only, never the raw palette; fill and text tokens are paired so contrast meets WCAG 2.2 AA.

## Motion

CSS and `tw-animate-css` only; no motion library. Tokens live in the `@theme` block of the theme stylesheet.

- **Tokens**: easing and duration values are theme tokens referenced through their utilities, never a raw `cubic-bezier(...)` or millisecond value in a component.
- **Budget**: everything 300ms at most except sheets and drawers (500ms at most); an exit is faster than its enter.
- **Properties**: movement, size and position animate only through `transform`, `scale`, `translate`, `rotate` and `opacity`; a transition list names the property the utility actually sets; colour and shadow state transitions are fine; never layout properties (`width`, `height`, `top`, `margin`).
- **Press feedback**: `active:scale-[0.97]` on the pressed control, never on `:hover`.
- **Do not animate** high-frequency actions: table rows and sorting, keyboard shortcuts, filters, typing.
- **Reduced motion** is handled once, globally, in the theme stylesheet (`@media (prefers-reduced-motion: reduce)`): components add no `motion-reduce:` variants for what it covers; any keyframe animation it does not cover is avoided or gets its own `motion-reduce:` variant.

## Enums

1. **ALWAYS use enums for status/state values** — never plain string literals like `'active' | 'warning' | 'critical'` (`if (status === OrderStatus.CANCELLED)`, never `if (status === 'cancelled')`). This applies to UI-level statuses (threshold states, filter modes, view states), NOT to i18n keys or CSS class names. A formatter, style or behaviour chosen per enum value is an exhaustive `Record<Enum, …>` constant, never an `if … else` chain with a default branch.
2. A Zod schema over a TypeScript enum uses `z.enum(MyEnum)`, never `z.nativeEnum(MyEnum)`.

Enforced by: Biome · no-zod-native-enum

## Utils

**ALL utility helpers MUST be semantic static classes in PascalCase** in `features/{feature}/helpers/` — never standalone exported functions, never generic names, one class per file named after it.

Enforced by: Biome · no-exported-helper-function

## Dates

**Calendar dates**: a date-only value (stored as UTC midnight, or a `YYYY-MM-DD` bucket returned by an analytics endpoint) is ALWAYS formatted with `timeZone: 'UTC'`, NEVER in the viewer's zone (it shows the previous day west of UTC). Only date-times and instants use the viewer's zone.

**Date rendering** — dates are rendered through static `*Formatter` helpers, never inline `toLocaleDateString`, `toLocaleTimeString` or `new Intl.DateTimeFormat`.

## Error Handling

- **Preferred**: one shared `MutationToastHelper.withToast` spread into the mutation options for standardized toast + error handling; extra success work goes in its config's own `onSuccess`, never a sibling `onSuccess` after the spread.
- **Manual** (custom logic): `ApiErrorConverter.toTranslationKey(error, ERROR_MAP)` + `tErrors(key)`; Zod errors via `ZodValidationErrorConverter.getValidationErrorMessage(field, error, tValidation)`.

## Forms

- **Setup**: React Hook Form + `zodResolver` over the `…RequestSchema` of the shared contracts, typed with its `XRequest` (`useForm<XRequest>`) — never a local schema, never a resolver cast. A schema that keeps a real `transform` declares both sides (`useForm<XRequest, unknown, z.output<typeof XRequestSchema>>`) instead of casting. A date field holds the ISO string.
- **Controller inputs**: every Controller-based control MUST forward `ref={field.ref}` to its focusable element, otherwise RHF `setFocus` and focus-on-error silently do nothing.
- **Paginated options**: a dropdown whose options come from a paginated list endpoint uses `useInfiniteList` + a searchable select — never a plain `Select` over a one-shot `useGet{Entities}()`. Its `searchField` is a real filter field of the backend list query. The selected value stays visible when it is not in the loaded page, and a submit decision never reads the live option list.
- **Accessibility**: ALWAYS use `FormField` > `FormItem` > `FormLabel` + `FormControl` + `FormMessage`.
- **Disabled confirm**: NEVER disable a submit/confirm button because a field is invalid without a visible, translated message for that field: `aria-invalid` on the field, the message linked via `aria-describedby` and rendered with `role="alert"` (WCAG 3.3.1).
- **Errors**: `setError` always carries a translated `message` (an error without one blocks the submit and shows nothing). Never `noValidate` on a shared form or modal.
- **Values**: a `useForm` default taken from a prop that can change while the form stays mounted remounts the form with `key={<that value>}`. A `setValueAs` converter maps `null` and `undefined`, as well as `''`, to `null`.
- **Inline create panels** (a related entity created inside a parent form): reset with explicit values, never a bare `reset()`; the panel blocks the parent's submit and close while open or in flight, and only one panel is open at a time; a handler that awaits a request releases its busy flag in `finally` and shows the failure; focus returns to the opening control on every close.

## Hooks

| Type | Pattern | Location |
|------|---------|----------|
| Query | `useGet{Entity}s`, `useGet{Entity}` | `hooks/{sub}/queries/` |
| Mutation | `useCreate{Entity}`, `useUpdate{Entity}`, `useDelete{Entity}`, `useResolve{Entity}` (POST that only reads — never `useGet*`) | `hooks/{sub}/mutations/` |
| UI (form) | `use{Entity}Form` | `hooks/{sub}/ui/` |
| UI (list) | `use{Entity}TabContent` | `hooks/{sub}/ui/` |

- Always invalidate queries on mutation success
- UI hooks compose query/mutation hooks + local state
- List hooks use the shared list hooks (`useListSearch`, `useModalState`, `useDeleteConfirmation`)
- Detail query hooks take `id: string | null` and guard with `enabled: id !== null` (never `!!id`); the caller converts any empty value to `null` first (`|| null` when it can be `''`, `?? null` when it can be `null`/`undefined`)

Enforced by: Biome · no-double-negation-enabled

- A query whose failure the component renders inline sets `meta: { showGlobalError: false }`; a list hook other components share never does — the page gets its own key nested under `lists()`
- A mutation rejected with a specific 409 code because the cached data changed invalidates that query in `onError` for that code only
- An "empty" reason shows only when the query is neither loading nor errored
- TanStack Query keeps the last `data` after a failed refetch and after `enabled` turns false: a polling query shows the blocking error only on `isLoadingError` (`isRefetchError` is a notice over the retained data); a value that must vanish then is derived in one hook returning `null` when `!enabled || isError`
- A query that must refresh on every focus or mount sets `refetchOnWindowFocus` / `refetchOnMount` to `'always'`
- A session is never discarded with `queryClient.clear()`: invalidate or remove the specific query keys

Enforced by: Biome · no-query-client-clear

- One action fired from several triggers derives every trigger's busy state from `useIsMutating({ mutationKey })`
- A UI flag reads the owning entity's own query, never a child embedded in another entity's cached detail
- A shared helper with a translated fallback is wrapped once in a hook that every surface uses

## i18n

**NEVER hardcode user-facing text** — includes aria-labels, tooltips, alt text.

| Type | File | Access |
|------|------|--------|
| Feature text | `{feature}.json` | `useTranslations('feature.section')` |
| API errors | `errors.json` | `useDynamicTranslations('errors')` |
| Validation | `validation.json` | `useDynamicTranslations('validation')` |

**Key structure**: `{ "feature": { "section": { "title": "...", "fields": { "name": "..." } } } }`. After adding translations, run the translation-coverage test.

**Composed text**: translated fragments are one ICU message rendered with `t.rich` (tag names differ from argument names, user data passed as values), never joined with a literal separator in JSX.

**Stored names in text**: for a shared constant object whose key differs from its value (`DIRECT_SYSTEM: 'direct_system'`), any user-facing text that shows a name the user types or that is looked up uses the value, in every locale — never the key. The key is a TypeScript identifier only.

## Query Keys

- **Factory** in its own file `hooks/{sub}/{entity}Keys.ts`, hierarchy `all → lists() → list(params?) → details() → detail(id)`
- Namespace with the feature domain: `['sales', 'orders']` not `['orders']`
- Separate `list`/`detail` segments (no cascade invalidation)
- Sub-resources nest under `detail(id)`
- NEVER hardcode arrays — always use factory methods (including in tests)

Enforced by: Biome · no-hardcoded-query-key

- `lists()` for mutation invalidation, `list(params)` for query keys

## Routing

- **NEVER hardcode route strings.** Use `RouteManager` methods (`router.push(OrderRoutes.detailPath(OrderSubroute.LINES, orderId))`, never `router.push('/orders/...')`).
- **RouteManager creation**: `features/{feature}/config/{Feature}Routes.ts`, registered in the routes registry under `src/config/routes/`.
- **Router hook**: `useRouter` comes from the locale-aware navigation module (`@/i18n/navigation`), never from `next/navigation`.
- **Subroute constants**: Always export a `{Feature}Subroute` object, NEVER pass free strings to `detailPath()`.
- **URL values are untrusted**: a render-time conversion of a URL-derived value goes through a helper returning `Nullable` and a `null` param is left out — never a throwing conversion in render or `useMemo`.

## System Fields

A system field is defined in `features/{feature}/config/{Entity}SystemFields.ts` and is done only when its translation keys exist in all locales and every surface (list table, create/edit modal allowlist, detail General Information allowlist) is wired or its absence is written down.

## Testing

Vitest unit, component and hook tests (happy-dom).

1. **Fixtures**: contract mothers only, each imported by file from the shared contracts' test mocks (`UserResponseMother.admin()`, `CreateOrderRequestMother.random()`, `PaginatedResponseMother.of(items)`); they return plain `*Response` / `*Request` objects; ids via `Uuid.generate()`. Never hand-rolled mock data or a local fixture builder, never a domain class, Builder or class mother, never `.toJson()` / `.toPrimitives()` in a test, and never `as` to satisfy a type: a missing variant is an override or a new named variant in the mothers. A failed API call is `createApiError(code)`, never a local error class. A partial hook mock is never cast to `ReturnType<typeof useX>`: mock the hook with a typed factory or typed hoisted state.

Enforced by: Biome · no-hook-return-type-cast

2. **Schemas**: the real schema, imported by its file subpath, never a local `z.object({...})` copy, never a resolver cast. Response fixtures carry ISO string dates and only the fields the schema declares. Never assert Zod's default messages: assert the field's `role="alert"` element.
3. **Providers**: a component calling a TanStack Query hook, directly or through a child it renders, renders inside a `QueryClientProvider`. Never mock the toast library per test (it is mocked globally in `vitest.setup.ts`). `userEvent` over `fireEvent` (`fireEvent.change` does not drive React Hook Form). Never `vi.mock('next-intl')`: use the intl test wrapper.
4. **Mocks**: `vi.clearAllMocks()` does not reset `mockResolvedValue` / `mockReturnValue`: a mock whose value varies between tests gets `mockReset()` plus its default in `beforeEach`. A hook mock never re-implements the real hook's derived logic. One `vi.mock` per mocked file.
5. **`isolate: false`**: global mocks go in `vitest.setup.ts`; no test relies on module-level mutable state; nothing a file installs outlives it (a module mock of a library other files use for real, a global stub, a persistent `mockImplementation` on `localStorage`). Never `vi.stubGlobal`: spy with `vi.spyOn(globalThis, name)` and restore it in `afterEach`.

Enforced by: Biome · no-stub-global

6. **Runtime values**: never rely on `process.env.TZ` — zone-dependent formatting takes the zone as a parameter.
7. **Every assertion can fail** against the regression it guards; prove it by mutating the production condition. A negative assertion has a positive twin and runs after the async work it depends on; a selector targets the element under test, never any match.
8. **Coverage shape**: a new enum value joins the existing exhaustive `it.each` table; an edit form's save tests include a record with its optional fields `null`, saved unchanged.
9. **Visual layout**: fidelity to the design (sizes, spacing, alignment) is checked by UI-evidence captures and design review, not by unit or component geometry tests.

## E2E

Playwright specs `e2e/domain/{feature}/*.integration.test.ts`, run against one shared database, one shared admin and one shared technician. A violation of any rule below is rejected in review.

1. **Isolated company**: a spec that creates data runs in an isolated company created in `beforeAll` and disposed in `afterAll`, and seeds through its API client; the shared authenticated page only for read-only specs over the shared seed.
2. **Own data**: every row a test reads or asserts on is created by its file with a per-file suffix. Never edit or delete global-setup rows nor depend on rows other files mutate; never assert the count, order or emptiness of a listing other files write to without filtering by own data.
3. **Seed and teardown**: seed in `beforeAll`, tear down in `afterAll`, never a `test('setup|cleanup: …')`. Teardown undoes every row created outside the isolated company, in reverse dependency order, and asserts its failures empty.
4. **No waiting by time**: never `waitForTimeout`, `setTimeout`, a hand-rolled poll, `waitForLoadState('networkidle')` or `await request.response()`; web-first assertions, `waitForURL` and `waitForResponse` instead. After a debounced search, wait for the response with the query the control really sends.

Enforced by: Biome · no-e2e-time-waits

5. **Unambiguous locators**: `getByTestId`, or `getByRole` / `getByLabel` / `getByText` with a string name and `exact: true`, scoped to the row, card, dialog or landmark acted on, resolving to one element; never `.locator('<selector string>')`; `.first()` / `.nth()` only over a collection the test created and orders. A toast is located by its text, never by its container selector alone.

Enforced by: Biome · no-e2e-string-locator

6. **Serial only for real dependency** (step N consumes what step N-1 created in the UI), declared per describe (`test.describe.serial`), never a file-level `test.describe.configure({ mode: 'serial' })`; independent tests share no mutable `let`.

Enforced by: Biome · no-file-level-serial

7. **Deterministic inputs**: no assertion depends on `Date.now()`, the machine's locale or time zone, or a background job the test did not trigger and await. Request datetimes are full ISO instants (`toISOString()`), date-only fields `YYYY-MM-DD`. A response body is parsed with its real shared schema, never cast with `as`.
8. **Never hide flakiness**: no `retries`, `test.fixme`, `test.skip`, `test.slow()` or wider timeouts to pass. A pre-existing test you did not touch that fails is reported, not patched.

Enforced by: Biome · no-e2e-skip-or-retries

9. **Assertions that can fail**: a "stays put" assertion first proves the container can scroll; a "fits" assertion uses `toBeInViewport({ ratio: 1 })`; no overlap and one-line layouts are asserted on `boundingBox()` in each shipped locale; a toast by its text.
10. **UI evidence**: every state a change introduces beyond the happy path (load error, empty, filtered-empty, conflict, disabled or null variants, confirmation toast) is asserted, then captured with `page.screenshot` (never `toHaveScreenshot`).
11. **Sweep on change**: a change that relabels a field or column, adds `aria-hidden` to a driven control, or adds a mandatory step to a flow updates every e2e that locates the old label or role, or walks the flow, in the same change.
