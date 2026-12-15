# Web App Architecture

Feature-based Next.js App Router frontend. Paths are relative to the web package root.

## Feature-Based Structure

```
src/
├── app/[locale]/              # Next.js pages — thin wrappers importing from features
├── features/shared/           # Reusable components, hooks, helpers, types
├── features/{name}/           # Feature modules (domain-specific)
│   ├── components/{sub}/      # UI: modals/, form/, list/, table/, detail/
│   ├── hooks/{sub}/           # TanStack Query hooks + query key factories
│   │   ├── {entity}Keys.ts   # Query key factory
│   │   ├── queries/           # useGet* only
│   │   ├── mutations/         # useCreate*, useUpdate*, useDelete*
│   │   └── ui/                # use*Form, use*TabContent (compose queries + state)
│   ├── api/{sub}/             # API functions ({sub}.api.ts)
│   └── config/                # RouteManager, SystemFields, constants
├── messages/{locale}/         # Translations: {feature}.json, errors.json, validation.json
├── i18n/                      # next-intl config + test helpers
├── config/routes/             # RouteManager registry, RouteHelpers
└── lib/                       # API client, utils
```

### Reusable layers

- `src/features/shared/` — reusable components, hooks and helpers (`components/`, `hooks/`, `helpers/`)
- `src/hooks/` — app-wide hooks (pagination, dynamic translations, feature flags, event tracking)
- `src/features/{name}/` — the touched feature's own components, hooks, api functions and config
- `src/config/routes/` — RouteManager registry and route helpers
- `src/lib/` — API client and utils
- The shared contracts package (types, schemas, error maps) and the shared UI package (primitives) of the monorepo, imported by the subpath of the file that declares each symbol

## Data Flow

```
shared contracts (types, schemas, error maps)
       ↓
features/{name}/api/        →  api.get/post/patch/delete + *Response/*Request/*Query types
       ↓
features/{name}/hooks/      →  TanStack Query (queryKey from factory, queryFn from api)
       ↓
features/{name}/components/ →  React components consume hook data
       ↓
app/[locale]/{route}/page   →  thin page wrapper: <PageLayout> + <FeatureComponent />
```

## Example: Orders Feature

**Page** (`app/[locale]/orders/page.tsx`):
```tsx
<PageLayout header={<PageHeader title={t('title')} />}>
  <OrdersPage />
</PageLayout>
```

**Component** (`features/orders/components/OrdersPage.tsx`):
- Uses `useGetOrders()` for data, `useCreateOrder()` for mutations
- Renders the list with `OrderCard`, modals with `OrderFormModal`

**Hook** (`features/orders/hooks/orders/queries/useGetOrders.ts`):
```tsx
useQuery({ queryKey: orderKeys.list(), queryFn: getOrders })
```

**API** (`features/orders/api/orders/orders.api.ts`):
```tsx
export async function getOrders(): Promise<OrderListResponse> {
  return api.get<OrderListResponse>(BASE_URL, { auth: true });
}
```

**Shared contracts**, each imported from the file that declares it: `OrderResponse`, `OrderListResponse` (response schemas file), `CreateOrderRequest` and `CreateOrderRequestSchema` (request schemas file, the schema feeds the form), `API_ORDER_ERROR_MAP` (error map file).

## i18n Structure

- `messages/en/{feature}.json` — feature text, `systemFields.*` labels
- `messages/en/errors.json` — backend error translations (keyed by ErrorMap values)
- `messages/en/validation.json` — Zod validation messages per feature
- Client: `useTranslations('feature.section')` / `useDynamicTranslations('errors')`
- Server: `getTranslations('feature.section')`
