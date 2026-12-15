# Mobile App Architecture

Capacitor-wrapped React SPA. Paths are relative to the mobile package root.

## Runtime Model

Capacitor wraps a Vite-built SPA as a native app. Web code runs in a WebView; native features (Camera, StatusBar, Keyboard, Haptics) are accessed via `@capacitor/{plugin}` imports. `Capacitor.isNativePlatform()` gates native-only code. `npx cap sync` pushes web builds to the native projects.

## Project Structure

```
src/
├── config/            # Routes constants, app config
├── features/          # Feature modules
│   ├── shared/        # Cross-feature components, hooks, helpers
│   └── {feature}/     # auth, orders, profile, ...
│       ├── components/
│       ├── hooks/
│       └── api/
├── i18n/              # i18n configuration
├── lib/               # Library wrappers
├── locales/           # Translation files ({locale}/{feature}.json)
├── providers/         # React context providers
├── routes/            # TanStack Router file-based routes
├── globals.css        # Global styles + safe area utilities
└── main.tsx           # Entry point + router config
```

### Reusable layers

- `src/features/shared/` — cross-feature components, hooks and helpers (`components/`, `hooks/`, `helpers/`)
- `src/features/{feature}/` — the touched feature's own components, hooks and api functions
- `src/lib/` and `src/providers/` — library wrappers and React context providers
- The shared contracts package and the shared UI package of the monorepo, imported by the subpath of the file that declares each symbol

## Routing

TanStack Router with file-based routing in `src/routes/`. The route tree is auto-generated (`routeTree.gen.ts` — never edit). `_authenticated.tsx` is a pathless layout route that guards protected pages via `beforeLoad` + `redirect({ to: Routes.LOGIN })`. All route strings come from `src/config/Routes.ts`.

## Data Flow

```
shared contracts (schemas, enums, error maps, pure helpers)
       |
   api/*.api.ts (fetch calls to the backend)
       |
   hooks/use*.ts (TanStack Query: useQuery/useMutation)
       |
   components/*.tsx (React components)
       |
   routes/*.tsx (TanStack Router pages)
```

## Shared Contracts

Imported by file, by the subpath of the file that declares the symbol (`<shared>/domain/order/schemas/OrderSchema`). Provides Zod contracts and schemas, enums, error maps, pure helpers and the contract mothers tests build their fixtures from. Request schemas are reused for form validation via `zodResolver`. Rules for API typing and test fixtures: [conventions.md](conventions.md) › API, › Testing.

## UI Components

The primitive components live in the shared UI package, imported from the file that declares each one (`<ui>/components/button`). Feature-specific components go in `features/{name}/components/`. Generic reusable components go in `features/shared/components/`.

## Example: Auth Feature Flow

1. The shared contracts export `LoginRequestSchema` (Zod) and its derived `LoginRequest` type
2. `features/auth/api/auth.api.ts` defines the `login(data: LoginRequest)` fetch call
3. `features/auth/hooks/useLogin.ts` wraps it in `useMutation`, handles success/error
4. `features/auth/components/LoginForm.tsx` uses `useForm({ resolver: zodResolver(LoginRequestSchema) })` and calls the mutation on submit
5. `routes/login.tsx` renders `LoginForm` as a public route
6. On success, `navigate({ to: Routes.HOME })` sends the user to the authenticated area
