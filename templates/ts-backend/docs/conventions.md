# Backend Conventions

Every backend rule lives here, once. Paths are relative to the backend package root. The layers and the request flow are in `architecture.md`.

## Domain Models
### Rules
1. Business logic lives in the domain model, never in use cases.
2. Boolean queries (`isActive()`, `isAdmin()`) for state checks.
3. Command methods (`ensureIsEditable()`, `markAsCancelled()`) for transitions.
4. Never access `.role`, `.status`, etc. directly in use cases.
5. **State is private and encapsulated.** Fields are `private` (`_status`, `_lines`); expose behaviour, not data.
6. **Never expose a mutable internal collection.** A getter that returns the live array lets callers mutate the aggregate behind its back. Return a read-only view (`ReadonlyArray<…>`) or, better, an intent-revealing query (`hasActiveLine()`, `getLineOrFail(id)`).
7. **Collection logic belongs inside the aggregate.** Any `find` / `filter` / `some` / `every` / `reduce` over an aggregate's children is a named query or command **on the aggregate**, never in a use case (see `Order`'s `hasActiveLine()` and `getLineOrFail()`).
8. **Value objects own their rules** — validation, equality, formatting and any rule about their value live on the value object, not on primitives passed around (no primitive obsession). See `OrderCode`, `OrderStatus`, `Money`.
9. **Child entities carry their own behaviour** and the root delegates to them: the root locates the child and calls a command on it (`line.markAsShipped()`), it does not re-implement the child's rule.
10. **Derived status invariants.** When an aggregate status is derived by a recalculation reachable from several commands (e.g. `Order.recalculateStatus` from confirm, `removeLine`, `detachCustomer`), every invariant tied to entering that status MUST live inside the recalculation, never in a single command.
11. **Ordinals.** Never derive the next position number from `length + 1`: removals make it collide with a surviving one. Use `max(existing) + 1` (1 when empty) and tie-break consumers' sorts on a second key.
12. **Command parameters.** A root command that would take three or more value parameters, or two adjacent parameters of the same type, takes one named contract object from `{entity}/contracts/` (`markLine(actor, lineId, mark: OrderLineMark)`). When that input selects a transition by a status field, the child maps it with an exhaustive `switch`.
13. **One-way module dependencies.** An aggregate never imports an enum of a module that depends on it to branch on it. The module that owns the discriminator exposes one intent-revealing method that picks the command, and the aggregate offers a command per case.
14. **Values copied from deletable aggregates.** A read model that shows a value derived from another aggregate that can be deleted (a message timestamp, a title) copies it onto its own aggregate at creation as an immutable, non-nullable field, never resolved at read time with a fallback.

### Naming
| Method type | Pattern |
|-------------|---------|
| Boolean query | `is{State}()`, `has{Thing}()` |
| Role check | `is{Role}()` |
| Ownership | `belongsTo{Entity}(id)` |
| Guard | `ensure{Condition}()` |
| State transition | `markAs{State}()` |
| Mutation | `update{Field}(value)` |
| Child-collection command | `add{Child}()`, `remove{Child}()`, `{verb}{Child}(childId, …)` |
| Child-collection query | `has{Child}…()`, `get{Child}OrFail(id)` — keep internal/read-only when possible |

Pattern: `if (actor.isAdmin())`, not `actor.role === ADMIN`; `order.ensureIsEditable()`, not `if (status === CANCELLED) throw`.

### Tell, Don't Ask
Tell an object what to do; do not pull out its state and decide for it. When a decision depends on an entity's internal data, the logic belongs **on the entity**, not in the use case. **Tell** for invariant enforcement and state transitions — the object owns the rule and throws its own named error. **Ask** is acceptable only for orchestration decisions the use case legitimately owns — choosing which path to run, role-based branching — and even then through a behavioral query (`actor.isAdminOrManager()`), never a raw field. The line: never reconstruct a domain rule outside the object; if a branch re-derives whether an entity is editable, valid, expired, or transition-legal by reading its fields, move it into a query (`is…()`, `has…()`) or a guard (`ensure…()`) on the entity.

### Enums
1. Domain enums use UPPERCASE values **identical** to the member name: `enum OrderStatus { ACTIVE = 'ACTIVE', CANCELLED = 'CANCELLED' }`.

Enforced by: Biome · enum-value-uppercase

2. The Prisma enum MUST mirror it: member name === value === DB label, all UPPERCASE. Use **only** `@@map("snake_case_type")` for the TYPE; **NEVER** a per-member `@map(...)`. A per-member `@map` makes the Prisma client return the member NAME on reads while the DB stores the mapped (lowercase) value, diverging from the domain enum and breaking response serialization.
3. Repository mappers cast enums **directly** (`x as OrderStatus`) — this works precisely because member === DB label === value. No conversion helpers.
4. A Zod schema over a TypeScript enum uses `z.enum(MyEnum)`, never `z.nativeEnum(MyEnum)`.

Enforced by: Biome · no-zod-native-enum

### Optional Fields
Every optional field of a domain class stores `null`, never `undefined`. This is non-negotiable for every **new** optional field: `null` in the constructor, `create()`, `toPrimitives()`/`toJson()`, `fromPrimitives()`, getter, update setter and the persistence codec; trimmed strings normalize with `|| null`, everything else with `?? null`. Every write path of an optional trimmed string (`create()`, copy factories, update setters) goes through one private static normalizer (`value?.trim() || null`), so no path stores a padded or blank value that bypasses a uniqueness check. A getter of an optional relation returns the type or `null`, never `undefined`.

### Serialization Codecs (two independent codecs per entity, never mixed)
1. **Domain codec** — `toPrimitives()` / `fromPrimitives()` plus a `{Entity}PrimitivesSchema` Zod schema that declares exactly what `toPrimitives()` emits, internal fields included. It is the only path for a cache (store `toPrimitives()`, rebuild with `{Entity}.fromPrimitives({Entity}PrimitivesSchema.parse(json))`), persistence rehydration and `validate()`. Use a date codec for every date, never `z.coerce.date()` (a cached `null` would become 1970-01-01).
2. **HTTP contract** — `toJson(): {Entity}Response`, the type of the response schema, emitting exactly the fields it declares; internal fields live only in `toPrimitives()`, never added to a response schema to serve the cache.
3. A domain codec is required when the entity is cached or has `validate()`, and for every child its `toPrimitives()` nests.
4. No `fromJson()` factory; no frontend instantiates an entity; no infrastructure persists or rehydrates through `toJson()`. A new field reaches the constructor, `fromPrimitives()`, `toPrimitives()`, `toJson()` and the codec in the same change.

## Aggregates & Repositories
The model (what an aggregate is, sizing, the `Order` reference) is in `architecture.md` › Aggregates. Its rules:

1. **One aggregate → one write repository → one `save(root)`.** The whole aggregate is persisted in a single call, inside `transactionManager.run(...)`. All of its changes commit together or not at all — never a partial write.
2. **Loading returns the whole aggregate.** `findById` hydrates the root with its children and value objects; a use case never assembles the aggregate from pieces.
3. **Children are reached and mutated only through the root.** A use case calls a command on the root, which locates the child and delegates.
4. **Other aggregates are referenced by id** (or a read-only snapshot loaded for display), never owned as a mutable child.
5. **Change tracking lives in the aggregate.** The root exposes `pullDirty{Children}()`, `pullRemoved{Child}Ids()`, `pullNew{Children}()`; the repository consumes them inside the transaction (upsert dirty, delete removed, insert new).
6. **Never a writer repository for a child of an aggregate.** No `OrderLineWriter.save(line)` for a line that belongs to an `Order` — mutate through the root and `save(root)`. A child has no repository of its own and records no events of its own: the root records them.
7. **A read-only repository for a child model is acceptable** — and only for reads/queries exclusive to that model (a reader: findById/findByCriteria/count, no `save`/`delete`). New code never writes the aggregate's children through it.
8. **Cross-aggregate writes.** When one operation changes two distinct roots, each root is saved through its own repository inside the same `transactionManager.run(...)`, `publishAll` last; never reach into another aggregate's children. Domain events are for genuinely asynchronous reactions.
9. **Design the aggregate BEFORE writing the use case.** If you find yourself reaching for a second repository to write a piece of what you just saved, the aggregate boundary is wrong.
10. **Prisma error codes live in one `PrismaErrorInspector`** in `repositories/shared/` (`isUniqueViolation` P2002, `isForeignKeyViolation` P2003), each behind a named constant. A repository never declares its own private `'P2xxx'` check; add the missing predicate to the inspector and map it to the named domain error.

## Use Cases Orchestrate
A use case only orchestrates: **authorize / load** (reuse the find use case; it returns an authorized, fully hydrated root) → **tell** (intent-revealing commands on the domain objects) → **save** (one `save(root)` per aggregate root touched) → **publish** (`eventBus.publishAll(root.pullDomainEvents())`), save and publish committed together as Transactional Writes says.

Red flags inside a use case:
- Array manipulation (`filter`/`map`/`some`/`reduce`) over domain data → move it onto the aggregate.
- Branching on raw fields (`if (entity.status === …)`) → a query/guard on the entity.
- Building child entities and saving them separately → mutate via the root, `save(root)`.
- More than one repository for the **same** aggregate → missing aggregate boundary.
- Private helper methods that contain business rules, or that load an entity and throw a named error → the rule belongs on the domain object; the lookup is its own `Find{Concept}` use case.
- A long constructor injecting many repositories → usually a missing aggregate or a missing domain concept.

## DRY
1. Shared logic lives **once**, and on the thing that owns it: the domain object, a value object, a **domain service** (only when the rule spans aggregates and belongs to none), or a shared helper under an existing shared location (`application/shared/`, `repositories/shared/`).
2. No copy-pasted use cases, mappers, criteria builders or guards across modules.
3. **Before writing, reuse the existing composition** — see Use Case Composition.
4. Rule of three for extracting incidental duplication — but **domain rules are never duplicated even twice**: a rule that appears in two places is already misplaced; move it onto the object that owns it.

## Clean Code
1. One responsibility per unit (method, class, file). If a method needs the word "and" to describe it, split it.
2. Intention-revealing names — the name states what it is or does; no abbreviations that need a mental lookup. A flag that gates a family of features is named after the family, never after its first consumer.
3. Small methods; prefer early returns over nested conditionals.
4. No dead code — no unused params, unreachable branches, or commented-out code.
5. No magic values — replace literals with named constants, value objects, or enums.
6. No boolean-flag parameters that switch behaviour — split into two intent-revealing methods.
7. **Use case imports** — a use case imports its siblings with `./` and everything else through the `@/` alias, never `../`.

Enforced by: Biome · no-application-parent-relative-import

8. **Use case logging** — a use case logs through the injected logger, never `console`.
9. **Use case ids** — a use case produces a production id through one injected or shared id generator, never `randomUUID()` called inline.

## Use Case Entry Point
1. A use case exposes exactly one public method, `execute` — a single application operation.
2. Do not add per-caller overloads (e.g. `executeForAuthenticatedActor`) to skip rework across compositions. If a composition would repeat work (like re-loading the actor), accept the cost or share a lower layer (repository / domain service) — never grow a second public entry point.
3. A genuinely different operation is a different use case, not a second method on the same one.
4. `execute` returns domain objects; the controller serializes them with `toJson()`.

## Use Case Composition
1. Reuse existing use cases for shared auth/loading — don't duplicate user lookup + entity fetch + scoping across use cases.
2. Inject the parent use case (not its repositories) when you only need its "fetch + authorize + return entity" behavior.
3. An orchestrating use case that authorizes the actor and resolves defaults passes its sub use case the resolved value, never the actor or the raw input to decide again.
4. **Structural assignability.** When a value already satisfies the target shape or type, pass it directly instead of rebuilding an equivalent object field-by-field.

## Use Case Registration
A use case is registered in the DI container under a named constant, in one place per module, never ad hoc at the call site. The container (`DIContainer` and `DependencyContainer` from `named-di`) resolves every dependency by name; a use case never builds its own dependencies. Register with `container.registerByName(NAME, Class, deps)`, never `container.register(Class, deps)`.

Enforced by: Biome · no-container-register

## Use Case Naming
1. Class names describe the **semantic operation**, not the caller's perspective.
2. The name must clarify **what the use case does** and **how it scopes data**.
3. Avoid `My`-prefixed names — they obscure the actual query scope.
4. Name by return type. `List{Entities}` returns a collection of the entities (`{Entity}[]` or a paginated response of them). A use case that returns one named domain object composing them with derived state is `Get{Model}By{Scope}`, never `List{Entities}`.
5. A use case that creates or removes a many-to-many association is `Link{A}To{B}` / `Unlink{A}From{B}`, never `Add` / `Remove`.

| Bad | Good | Why |
|-----|------|-----|
| `GetMyAccount` | `GetAccountByCompany` | Clarifies the scoping dimension |
| `ListMyTransactions` | `ListTransactionsByCompany` | Describes what data is returned and how |

## Use Case Inputs
1. HTTP contracts live in the shared contracts package the clients also import: one Zod schema with a derived type of the same name minus `Schema`. Never a hand-written `…JsonProps`, `…Input`, `…Body`, `…QueryParams` or `…FilterParams` type.

| Slot | Schema | Type |
|------|--------|------|
| Body | `{Action}{Entity}RequestSchema` | `{Action}{Entity}Request = z.input<…>` |
| Query string | `{…}QuerySchema` | `{…}Query = z.input<…>` |
| Path params | `{…}ParamsSchema` | `{…}Params = z.infer<…>` |
| Response | `{Entity}ResponseSchema`, `Paginated{Entity}ResponseSchema`, `{Entity}ListResponseSchema` | `{…}Response = z.infer<…>` |

2. Routes reference only named contracts imported by file: no inline `z.object(...)`, `z.array(X)`, `.extend(...)` or `.nullable()` in a route file, and never an entity schema in a response slot. Empty-body markers (`z.null()`, `z.void()`, `z.undefined()`) are the only inline schemas.
3. Dates cross HTTP as ISO strings both ways. The use case converts request dates through one shared date parser (`application/shared/IsoDateParser.ts`), never a raw `new Date(...)`. Response dates become ISO strings inside the domain object's `toJson()`, which the controller calls on the use case's result; the controller never converts a date itself.
4. Never declare input interfaces inside the use case file.
5. Signature: `execute(actorId, ...routingArgs, request: XxxRequest)`. Auth/routing as separate params; body/query inside `request`.
6. Internal use cases (not called by controllers) and single-id lookups may use positional args.
7. Zod parsing happens at the route (Fastify validator), never in the use case.
8. Controllers cast the body to its `XxxRequest` type (`request.body as CreateOrderRequest`). A list query, or a body whose schema has defaults the use case relies on, is cast to the parsed type inline (`request.query as z.output<typeof ListOrdersQuerySchema>`). No new exported type for the parsed form.

## Errors
1. Use cases and domain code throw named errors from `src/domain/{entity}/errors/` (e.g. `OrderNotFoundError`). Exception: builders (`src/domain/**/*Builder.ts`) may throw a plain `Error`: they fire only on a programming mistake, so a generic 500 is right. A contract stub may throw a plain `Error` with a `not implemented:` message until its implementation replaces it.

Enforced by: Biome · no-throw-plain-error

2. Reuse cross-cutting errors (`UnauthorizedError`, `NotFoundError`); add a new named error only when none fits, in `src/domain/{entity}/errors/`, patterned after its siblings. Its code comes from a shared `{ENTITY}_ERROR_CODES` constant; add the constant first. Tests compare codes through `{Error}.ERROR_CODE` (or the constant), never a string literal.
3. Never a catch-all (`catch {}` or an unfiltered `catch (error)`) that maps failures to an empty page, `false` or `null`: catch only the named domain errors that mean "absent / not accessible" (`instanceof XxxNotFoundError`, `XxxAccessDeniedError`) and rethrow everything else, so infrastructure failures surface as 500 instead of empty results. Unit-test both the mapped error and the propagation of an unexpected one. The only exception is a catch around a query that merely adds to a result the use case already holds (an enrichment query), when the catch leaves that existing result unchanged and logs a warning; declare it in the issue's plan and unit-test both the fallback and the rejection of the primary queries.

Enforced by: Biome · no-bare-catch

4. `instanceof AppError` does not separate domain errors from infrastructure failures when repositories wrap Prisma failures into a `DatabaseError` that is itself an `AppError`. A use case that must tell them apart classifies `error instanceof DatabaseError || !(error instanceof AppError)` as unexpected and tests it with a failing real repository dependency.

## HTTP Status Codes
1. Controllers, routes, middlewares, plugins and auth emit every status (`reply.code()` / `reply.status()`, route `response` schema keys, the `statusCode` field of error bodies) as a `StatusCodes` member from `http-status-codes`, never a number.

Enforced by: Biome · no-status-code-literal

## Domain Events
Lifecycle: `aggregate.record(event)` → `repository.save(aggregate)` → `aggregate.pullDomainEvents()` → `eventBus.publishAll(events)`
1. Events recorded inside the aggregate root, never in use cases.
2. Save before publish.
3. Always `publishAll(pullDomainEvents())`, never `publish()` for single events.
4. `buildEventAttributes()` — private method in the aggregate centralizes attribute extraction.
5. Subscribers live in `application/`, not `infrastructure/`.
6. In DI registration the event bus goes after the repositories; it is the last dependency unless the transaction manager is injected, which goes after it.
7. Subscribers are idempotent: a failed run is retried for the same event, so running it twice must not repeat a write, event or external call.
8. Events are stored in an outbox table and read by a consumer that may deploy and roll back independently. Never remove, rename or retype an attribute of an existing event while a consumer revision that reads it can still run: keep it for at least one release and drop it in a tracked follow-up. A new required attribute has a default for stored events that lack it.

| Concept | Convention | Example |
|---------|-----------|---------|
| Event class | `{Entity}{Action}Event` | `OrderLineAddedEvent` |
| `EVENT_NAME` | `{entity}.{action}`: two dot-separated lowercase kebab-case segments | `order-line.added` |
| Subscriber class | `{Action}On{EventName}` | `ReserveStockOnOrderLineAdded` |
| Subscriber `name()` | `{service}.{domain}.{snake}` | `shop.order.reserve_stock_on_order_line_added` |

Enforced by: Biome · event-name-form

## Transactional Writes
A use case that saves an aggregate and publishes its events MUST commit both atomically.
1. Wrap the aggregate save, any history/activity writes and `eventBus.publishAll(...)` in `transactionManager.run(...)`, with `publishAll` as the **last statement** inside the closure.
2. `run<T>(work: () => Promise<T>)` takes a **zero-arg** closure. Repositories resolve their client from the ambient transaction context — never the module-level `prisma` import, never a `tx` parameter.
3. Reads, authorization and domain mutations go **before** `run(...)`.
4. Inside the closure: fast **sequential** writes only. No `Promise.all`, no LLM / storage / HTTP calls. Slow steps stay outside — only the final save + outbox pair is wrapped. Loop-shaped flows use one transaction per iteration.
5. Repositories never open their own `$transaction`. A repository with multiple writes per `save` injects `TransactionManager` and uses `run(...)` — it is re-entrant, joining an ambient transaction or opening its own.

Enforced by: Biome · no-repository-transaction

6. Post-commit side effects (cache invalidation, session revocation, task enqueueing) run through an after-commit hook of the transaction context, or after `run(...)` returns. Their failure is logged and NEVER fails the request.
7. Raw `$queryRaw` / `$executeRaw` resolve the client from the ambient transaction context, never the module-level `prisma` import. Server-side timestamps in raw SQL are `NOW() AT TIME ZONE 'UTC'`, never bare `NOW()`: `TIMESTAMP(3)` columns hold UTC wall time and bare `NOW()` depends on the session timezone.

## Concurrency and Failure Safety
1. **Sweeps vs in-flight work.** When a sweep can move a long-running row (`PROCESSING`) to a terminal state, every post-claim write of the in-flight use case is conditional (`saveIfStatusIs(entity, status, updatedAtOfTheRowItSaved)`), and its refunds, counters and `publishAll` run only when that write applied.
2. **Eligibility after the lock.** A user's eligibility to act on a child is checked on the instance reloaded after the lock, through a domain query; a check before the lock is only an early exit.
3. **Replace with an empty result.** A use case that replaces the stored set of a source (rows plus files) with a freshly produced result returns early on an empty result, before any upload, delete or transaction; a deliberate clear is a separate explicit path.
4. **External references.** A stored external reference never proves its internal target exists: load the target through its live finder (not soft-deleted, same tenant) before using its id; a dead target is unresolved.

## Database Triggers
Triggers only maintain a denormalised read model that must stay exact for every writer; business rules never go into a trigger.

## Infrastructure Services
1. Adapters for an external service or capability live in `src/infrastructure/services/<service>/` — one folder per service (e.g. `services/payments/`), never a new top-level folder under `infrastructure/`.
2. Their tests live in `tests/infrastructure/services/<service>/`.
3. Every contract — repository and external-service ports, command/DTO interfaces, trace/metadata types — lives in the backend domain, `src/domain/{entity}/contracts/{Name}.ts`, never in `application/`.
4. A destructive adapter method whose scope comes from a caller-supplied string (`deleteByPrefix`) rejects a blank argument with a named `AppError` before calling the provider: providers treat an empty prefix as "everything".
5. Rows that reference stored objects: each run uploads under its own sub-prefix; the row change commits before the old files are deleted; files are deleted by the paths of the removed rows through a best-effort service, never by sweeping a prefix shared with in-flight runs; a failed run deletes only its own prefix.

## Caching
1. Caching is opt-in. Add a cache (a `Cache*Repository` decorator, a service cache) only when read volume or query cost justifies it, and state that reason in the change.
2. Every cache is actively invalidated on every committed write to its source data, including writes that bypass its repository: side `deleteMany`, schema cascades, other services. A writer with no invalidation path to a cache that holds its data is a bug.
3. TTL is a safety net only, never the freshness mechanism.
4. When invalidating a cache is costly (many writers, writes outside the repository) and the cache saves little, drop the cache.
5. The application layer never references a cache: no cache port or generation in `application/`. Invalidations live in the `Cache*` decorators registered in DI, so removing them from DI disables every cache.

## Repository Mappers
Every Postgres repository has a dedicated mapper at `src/infrastructure/repositories/mappers/Postgres{Entity}Mapper.ts`; never inline `mapToDomain` in repositories.

## Prisma Includes
1. All include shapes in `src/infrastructure/repositories/prismaIncludes.ts`.
2. Never inline `include: { ... }` in repository methods.
3. Naming: `{entity}Include` (or `{entity}ListInclude` / `{entity}DetailInclude`).
4. Always end with `as const`.
5. Compose by reference — large includes reuse smaller ones.

## Repository Contracts (Criteria-based)
Repository interfaces expose only a Criteria-based surface, per aggregate root (`delete` omitted when the entity is never deleted). `Criteria`, `Filter`, `Filters`, `Operator`, `Order`, `OrderTypes`, `FilterBuilder`, `InvalidCriteriaError`, `PaginatedQueryOptions` and `PaginatedQueryOrder` are imported from `query-criteria`; the Prisma converter from `query-criteria/prisma`. The port `CriteriaRepository<T>` (`src/domain/shared/contracts/`) and the `PaginatedQueryExecutor` (`src/application/shared/`) are project code.

```typescript
interface XxxRepository {
  findById(id: string): Promise<Xxx | null>;
  findByCriteria(criteria: Criteria): Promise<Xxx[]>;
  countByCriteria(criteria: Criteria): Promise<number>;
  save(entity: Xxx): Promise<void>;
  delete(id: string): Promise<void>;
}
```

`countByCriteria` is mandatory for any entity that could appear in a paginated list. When in doubt, include it. Composite-key entities may use multi-arg delete. Relation filters still go through `findByCriteria` (`relation` on the filter), never a dedicated `findByXxx` method. New and touched code passes the entity's `Props` interface as the generic of `Criteria.withFilters<T>()` and `FilterBuilder.create<T>()`.

Enforced by: Biome · criteria-builders-typed

**Conditional save (`saveIf…`).** The only sanctioned extension of the canonical surface is a conditional save such as `saveIfStatusIs(entity, expectedStatus)`. Use it only as a guard against a concurrent transition (for example a sweep racing the processor): it applies the write atomically only when the persisted row still matches the expectation read earlier, and returns `Promise<boolean>` telling whether it applied. The caller skips its side effects (refunds, events, counters) when it returns `false`. It writes the same columns as `save` (share one column set) and never replaces `save` for ordinary updates.

## Paginated Use Cases
1. Every use case that returns a paginated response from a listing backed by a `CriteriaRepository` MUST go through one shared `PaginatedQueryExecutor` — never build page/count `Criteria`, `Promise.all` find+count, or compute `totalPages` by hand.
2. Build the options from the query params with a shared options builder. Pass a literal options object with `orders` only when the order is fixed server-side or derived from the request.
3. Fixed multi-column ordering (e.g. a tie-breaker on `id`) goes through `orders` (`readonly PaginatedQueryOrder[]`, each `{ field, type: OrderTypes }`), never a hand-made `Criteria`. When `orders` is present and non-empty it takes priority over `sortBy`/`sortOrder`; the count query carries no order.
4. Post-processing of the page (enrichment, mapping) operates on `result.data` and reuses `result.pagination` as is.
5. The return type is one shared `PaginatedResponse<T>` — no ad-hoc `{ data, pagination }` interfaces.
6. Every field a listing route's query schema declares, inherited ones included, is applied by its use case; a filter that does not apply is `.omit`ted from the schema, never silently ignored.

## Testing
1. Generate ids with the shared id generator — never hardcode UUIDs.
2. Object Mothers by default, including auxiliary entities whose values don't matter; a Builder only for the entity under test when it needs values no Mother method offers. Never hand-built entities via the constructor or `fromPrimitives` with literal props. A repeated Builder chain becomes a Mother method. Class mothers live in `tests/mocks/{entity}/`, where `{entity}` is exactly the domain's folder name under `src/domain/`, imported as `tests/mocks/{entity}/{Entity}Mother`.
3. Never mock use cases. Only mock infrastructure (repositories, services); construct real dependent use cases with mocked repos.
4. Test names: `should...when...`, written from the body, never copied from an old name or guessed from the title. The `should` clause states only what the assertions check (a status code, an effect, a returned value), never a claim the body does not assert. The `when` clause names the setup or the triggering input (the role, the payload, the seeded rows, the stubbed failure); it is never filler that restates the outcome (`when the request succeeds`) or only says the code under test runs (`when the use case is executed`). In `it.each` titles the `%s` placeholders follow the `should`/`when` order.

Enforced by: Biome · test-title-should-when

5. One integration test file per endpoint. Integration files run in parallel workers on their own databases: own tenant per file, globally unique values (emails, slugs, codes) generated, never literals, cleanup in `afterEach`/`afterAll` never in a test, no `setTimeout`/sleep/polling, no count/order assertion over rows the file did not create, and no `retry`/`skip`/wider timeout to make a test pass.

Enforced by: Biome · no-integration-test-sleep

6. Every unit test lives under one of the vitest projects' globs. Tests of `tests/application/**` and `tests/domain/**` run non-isolated: never `vi.mock(...)`, `vi.stubGlobal`, unrestored fake timers or mutable module-level state there — mock through constructor injection; a test that needs a module mock belongs under `tests/infrastructure/**`. A test green alone but red in the full suite is a module-cache leak and moves there.

Enforced by: Biome · no-stub-global

7. **Integration files touch only their own rows.** Delete rows only through tenant-scoped cleanup helpers or by the ids the file recorded at creation, never with an unscoped `deleteMany`. Tests of a file run in declaration order against one shared fixture: compare a read-back value with one captured inside the test, never with the fixture's initial in-memory value.
8. **Fixtures describe states production can reach.** Children are seeded through the root's commands within its limits and guards; a raw-SQL seeder satisfies every `CHECK` constraint of its table (found in the migrations, not in `schema.prisma`).
9. **Every assertion can fail.** Confirm it by a one-line mutation of the production code that turns the test red. Hence: never compare a result with the constant the code builds it from, nor add an assertion already implied by an earlier one; a 403 test asserts the error code of the guard it targets; a use case that saves and publishes inside `transactionManager.run` has one test pinning publish after save and both inside the run. Assert the call's result or thrown error directly, never through a wrapper that turns a throw into a value. Never assert a duration in a unit test.
10. **A change updates what already pins it.** A change to a value, path, side effect or log greps the integration tests for the old expectation and updates every hit; a use case that starts rejecting a data shape gets every seed that reaches it fixed.
11. **Schemas in tests.** A schema in a backend test is the real one imported by its file, never a local copy.
