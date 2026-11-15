---
paths:
  - "{{project:environments.web.paths}}**"
---

# Web — Critical Rules

1. NEVER hardcode user-facing text → `useTranslations()`
2. WCAG 2.2 Level AA accessible
3. No barrel files, no non-null assertions
4. `Nullable<T>` instead of `T | null` (enforced in test code by `biome/no-null-union-type-in-tests.grit`; pre-existing violations are baselined in `biome.json`)
5. No hardcoded route strings — use RouteManager
6. Descriptive callback parameters (no abbreviations)
7. Import shared and ui by file subpath — the extensionless path of the declaring file (`@packages/shared/domain/shared/value-objects/Uuid`, `@packages/ui/components/button`); there is no root entry. Mothers (`@packages/shared/tests/mocks/<entity>/<Mother>`) only from Vitest tests, stories and Vitest setup files — never Playwright e2e (mothers have no `dist`)
8. NO COMMENTS and NO JSDoc — code must be self-explanatory; refactor (rename/extract) instead. Only exception: linter/compiler directives (`biome-ignore`, `@ts-expect-error`). See `apps/web/docs/conventions.md`
9. Use semantic tokens, never raw palette; fill vs. text (`text-warning-emphasis` for text over a light tint; `text-destructive-emphasis` for every destructive text and icon). Catalog: `packages/ui/docs/design-tokens.md`
10. Always run `{{project:environments.web.verification.typecheck_lint}}` before finishing
11. Tests: contract mothers imported by file from `@packages/shared/tests/mocks/<entity>/<Mother>` for fixtures (`UserResponseMother.admin()`, `PaginatedResponseMother.of(items)`) — never a domain class, Builder or class mother, never `.toJson()` / `.toPrimitives()`; ids via `Uuid.generate()`; validate against the REAL schema from its `@packages/shared/domain/<entity>/schemas/<File>` subpath, never a local `z.object` copy; never hand-roll mock data or use `as` to satisfy a type
12. Reachable overlays: a select/search/combobox floating panel inside a modal or any `overflow` ancestor renders in a portal and is collision-aware (Radix `Popover`/`PopoverAnchor` from `@packages/ui/components/popover`), never `position:absolute` inside the container — a clipped panel violates rule 2. See `apps/web/docs/conventions.md`. Ref: FLUX-1800, FLUX-1888.

For details: `{{project:environments.web.docs.path}}{{project:environments.web.docs.conventions}}` (invariants) + the `.claude/skills/web-*` skill of the layer you touch
