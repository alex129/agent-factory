## Backend entity → integration folders and e2e areas

Integration folders are under `apps/backend/tests/integration/`; web areas under `apps/web/e2e/domain/`; mobile areas under `apps/mobile/e2e/domain/`.

| Backend entity | Integration folders | Web e2e area | Mobile e2e area |
|---|---|---|---|
| address, address-asset, address-contact | address/, address-contact/, address-asset/ | business, operations | — |
| asset, asset-relation, asset-service, asset-consumable | asset/, asset-relation/, asset-service/, asset-consumable/ | business, operations | work-orders |
| contact, contact-relation | contact/, contact-relation/ | business, operations, customization | — |
| service | service/ | business, operations, catalog | work-orders |
| label | label/ | business, operations | — |
| unit, catalog-unit, unit-manual, unit-consumable, protocol-unit | unit/, units/, unit-manual/, protocol-unit/ | catalog, business, operations, analytics, superadmin | assistant, work-orders |
| protocol | protocol/, protocols/ | catalog, business, operations | work-orders, assistant |
| consumable | consumable/, consumables/ | catalog | — |
| catalog, catalog-subscription | catalog/, company-distributor/ | catalog, business, analytics, channels | — |
| document-extraction, knowledge-base, manual-chunk, manual-image, video | document-extraction/, video/, video-extraction/, knowledge-base/, unit-manual/ | catalog | — |
| playbook | playbook/ | customization, business, catalog, operations | — |
| custom-field, custom-field-value | custom-field/ | customization, business, catalog, operations | — |
| operations-config | operations-config/ | customization, operations | work-orders |
| planning, planning-config | planning/ | operations (`planning-*`, `work-sheet-unified-planning`) | — |
| work-order, work-order-relation, work-order-export | work-order/, work-order-export/, reports/, message-center/ | operations, business | agenda, work-orders, notifications |
| work-sheet | work-sheet/ | operations | work-orders, notifications, agenda |
| worksheet-report, pdf, printing | worksheet-report/, printer/ | operations (`work-order-report*`) | work-orders |
| report-message | report-message/, message-center/ | operations (`message-center`, `work-order-messages`) | work-orders, notifications |
| notification | notification/ | operations (`work-sheet-closed-notification`) | notifications |
| assistance, assistant-config, prompt, ai | assistance/, assistant-config/, prompt/, ai/ | superadmin, analytics | assistant |
| ai-output-report | ai-output-report/ | superadmin | assistant |
| technician-query, analytics | technician-query/, technician-query-analytics/, analytics/ | analytics | — |
| credit | credit/, credit-consumption/, me-credits/ | billing, superadmin | — |
| whatsapp | whatsapp/, whatsapp-bot/, whatsapp-functions/, whatsapp-webhook/ | channels | — |
| company, company-plan, company-distributor, license, user, auth, feature-flag | company/, company-lifecycle/, company-plan/, license/, user/, auth/, feature-flag/ | WIDE (isolated company, licenses, login, plan gating) | WIDE |

## Web feature → e2e areas

| Web feature (`apps/web/src/features/`) | Web e2e area |
|---|---|
| account, members | account |
| analytics | analytics |
| billing | billing (+ catalog, operations) |
| business | business (+ operations) |
| catalog, knowledge-base | catalog (+ business) |
| channels | channels |
| customization | customization (+ business, catalog, operations) |
| operations: planning*, work-orders, reports, message-center | operations (spec prefixes `planning-*`, `work-order-*`, `work-sheet-*`, `message-center`) |
| notifications | operations/`work-sheet-closed-notification` |
| superadmin | superadmin |
| auth, dashboard, shared | WIDE |

## Mobile feature → e2e areas

| Mobile feature (`apps/mobile/src/features/`) | Mobile e2e area |
|---|---|
| agenda | agenda (+ work-orders) |
| assistant | assistant (+ work-orders) |
| notifications | notifications |
| profile | profile |
| work-orders | work-orders |
| auth, login routes | auth (+ profile) |
| navigation, shared | WIDE (shell) |

## Chained Playwright pairs

These web specs depend on each other through Playwright project `dependencies`; selecting one always selects the other (the Preflight plan also expands them):

- `apps/web/e2e/domain/channels/channels.integration.test.ts` ↔ `apps/web/e2e/domain/channels/whatsapp-functions.integration.test.ts`

## Cross-cutting paths (WIDE impact)

A change under any of these reaches almost every test:

- `packages/shared`: the kernel (`src/domain/shared/**`), `package.json` (its `exports` map) and i18n;
- `packages/ui`;
- `apps/backend/prisma/` schema and migrations; backend `app.ts`, config, DI, middlewares, auth, `application/shared`; `apps/backend/tests/integration/setup/**`;
- web `features/shared`, dashboard, `lib/api`, i18n, config;
- mobile config, `lib`, providers, the routes root, `features/shared`, navigation.

**WIDE instruction:** do not try to cover everything. Add the critical areas of the entities the diff touches plus this smoke sample: web auth login, business assets, operations work-order create and close, catalog units; mobile work-orders (and `shell` when navigation changed). The rest is covered by the nightly.

## Cap

At most ~40 files per suite. Past that the Preflight turns into the full suite: keep the files closest to the changed behaviour and leave the rest to the nightly.

## Pitfalls

- Do not select tests from imports alone: every backend integration test imports the whole app (`buildApp`), so an import-based selection picks everything.
- Only paths ending in `.integration.test.ts` are valid in `impacted`: never a dependency-project file (`apps/<env>/e2e/domain/auth/setup.ts`, `apps/web/e2e/setup/warmup.ts`).
- When a change to `.github/workflows/tests.yml` moves a path out of a filter (or adds a scope output), Grep the whole workflow for every `needs.<job>.outputs.<name>` and `steps.<id>.outputs.<name>` that reads the filters and `run_all`: the job `if:` gates and the setup job's install, build and cache steps (`apps`) are consumers, not only the jobs named in the task. Lean jobs gate on those outputs, so a filter that no longer sets `run_all` or `apps` silently skips them. Never delete a test of an output because "no job reads it" without that Grep; pin each output the lean level depends on with an executed-step test of the scope step (`scripts/ci/tests-workflow-scope.test.mjs`).