# Backend Architecture

Clean Architecture for a Fastify + Prisma backend. Paths are relative to the backend package root.

## Layer Diagram

```
                    ┌─────────────────────┐
                    │   Infrastructure     │  routes/, controllers/, repositories/,
                    │                      │  di/, prisma/, mappers/
                    │  ┌───────────────┐   │
                    │  │  Application   │   │  use cases, subscribers, service ports usage
                    │  │               │   │
                    │  │  ┌─────────┐  │   │
                    │  │  │ Domain  │  │   │  entities, value objects, events,
                    │  │  │         │  │   │  repository interfaces, errors,
                    │  │  │         │  │   │  policies, specifications
                    │  │  └─────────┘  │   │
                    │  └───────────────┘   │
                    └─────────────────────┘
```

**Dependency rule:** always inward, never outward. Domain knows nothing about Application or Infrastructure.

## Design Principles

These five principles are the bar every backend change is held to. Their rules are in `conventions.md`:

1. **Clean code** — `conventions.md` › Clean Code.
2. **DRY** — `conventions.md` › DRY.
3. **Object orientation** — behaviour on the domain objects, not anemic models: `conventions.md` › Domain Models.
4. **Aggregates and repositories** — `conventions.md` › Aggregates & Repositories; the model below (Aggregates).
5. **Hexagonal boundaries** — below.

## Hexagonal Boundaries

- Domain (`src/domain/`) imports nothing from `application/` or `infrastructure/`.
- Use cases depend only on ports (domain `contracts/` interfaces: repository and external-service ports) and domain objects/services — never on Prisma, Fastify, or a concrete adapter; `application/` imports nothing from `infrastructure/`; use cases never import `@prisma/client` or `fastify`.
Enforced by: Biome · no-use-case-prisma-fastify-import
- Adapters in `infrastructure/` implement the ports; DI wires the concrete adapter to the port.

## Aggregates

An **aggregate** is a root entity plus the children that share its lifecycle plus the value objects that carry its rules. The root is the only entry point: you load it, tell it what to do, and save it as a whole. Its rules: `conventions.md` › Aggregates & Repositories.

### Sizing judgement

Prefer **one** aggregate when ownership is clear and the model is small and cohesive. **Split** only when the aggregate grows very large, or when a "child" turns out to be an unrelated model with its own independent lifecycle — then it becomes its own root, referenced by id.

### Read/query repositories (the nuance)

The aggregate rule constrains **writes and modelling**, not reads: a child model may have its own read-only repository for its exclusive queries (`conventions.md` › Aggregates & Repositories 7). An `OrderLineReader` (findById, findByCriteria, countByCriteria) reads order lines, while writes go through the `Order` aggregate.

### Cross-aggregate effects

Rule: `conventions.md` › Aggregates & Repositories 8.

### Canonical reference: Order

`Order` (`src/domain/order/Order.ts`) is the reference aggregate:
- Root → order lines, with value objects (`OrderCode`, `OrderStatus`, `Money`) carrying their own responsibilities.
- Intent-revealing commands (`addLine`, `confirm`, `cancel`) that locate the child internally and delegate to it.
- Change tracking via `pullDirtyLines()`, `pullRemovedLineIds()`, `pullNewLines()`.
- `PostgresOrderRepository.save(order)` (`src/infrastructure/repositories/PostgresOrderRepository.ts`) persists the entire aggregate in one `transactionManager.run(...)`: upsert root, persist each dirty line, delete removed lines, insert new lines.

## Directory Mapping

| Layer | Path | Contains |
|-------|------|----------|
| Domain | `src/domain/{entity}/` | Aggregate roots, entities, value objects (`value-objects/`), domain events (`events/`), builders (`builders/`), `Props` (`contracts/{Entity}Props.ts`), named errors in `errors/{Name}Error.ts`, contracts in `contracts/{Name}.ts` (repository ports, external-service ports such as messaging, crypto or formatters; command/DTO interfaces; trace/metadata types), specifications and domain services/policies. The kernel (aggregate root base class, domain event, event bus port, `Result`), the shared repository port `CriteriaRepository<T>` (`contracts/`) and cross-cutting errors live in `src/domain/shared/`. All pure: no I/O, no imports from `application/` or `infrastructure/`. |
| Application | `src/application/{entity}/` | Use cases, event subscribers and application services that orchestrate I/O. No interfaces/contracts — those live in the domain. |
| Infrastructure | `src/infrastructure/` | `routes/`, `controllers/`, `repositories/` (Prisma implementations of the repository ports), `di/`, `mappers/`, config loading, `services/<service>/` (adapters implementing domain ports, and inbound payload parsers that translate external payloads into application commands) |

### Reusable layers

- `src/domain/shared/` — kernel, the `CriteriaRepository<T>` port (`contracts/`), cross-cutting errors (`errors/`) and value objects (`value-objects/`)
- `src/domain/{entity}/` — the touched entity's own value objects, policies, specifications and contracts
- `src/application/shared/` — the `PaginatedQueryExecutor`, pagination, filter and search-term builders and cross-use-case guards
- `src/infrastructure/services/` and `src/infrastructure/repositories/` (with `mappers/`) — existing adapters, repositories and mappers
- `tests/mocks/` — class mothers and repository mocks

### Rings (inside → out)

1. **Domain.** `src/domain/{entity}/` holds the whole stateful domain (aggregates, entities, value objects, events, builders, errors), every contract (all ports, command/DTO interfaces, trace/metadata types) and the domain services/policies and specifications that take plain inputs and return a decision (an eligibility policy, a scope specification). File name = class name, one concept per file.
2. **Application.** Orchestrates (`conventions.md` › Use Cases Orchestrate). Depends on ports declared in the domain; declares no interfaces/contracts of its own.
3. **Infrastructure.** Implements ports (repositories, service adapters), parses inbound payloads into application commands, exposes controllers and routes, wires DI and loads config.

Arrows only point inward: infrastructure → application → domain.

### Infrastructure placement: services

Rule: `conventions.md` › Infrastructure Services 1-2. Example: `services/payments/` (`HttpPaymentGatewayClient`, `AesGcmTokenCipher`, `HmacSha256WebhookSignatureVerifier`).

### Contracts and the domain

Every contract the backend consumes lives in `src/domain/{entity}/contracts/`: `Props` (`{Entity}Props.ts`), repository ports, external-service ports (for example `domain/payment/contracts/PaymentGateway.ts`, implemented by `infrastructure/services/payments/HttpPaymentGateway.ts`), command/DTO interfaces (`CapturePaymentCommand`) and trace/metadata types. Types that cross the wire to a client (HTTP request and response schemas, error codes) live in the shared contracts package the clients also import; everything else is backend domain.

## Dependency Inversion

Repository (port) interfaces live in the domain, implementations in infrastructure. The entities they reference live in `src/domain/{entity}/`; the query primitives they take (`Criteria`, `Filter`, `Filters`, `Operator`, `Order`, `OrderTypes`, `FilterBuilder`, `InvalidCriteriaError`, `PaginatedQueryOptions`, `PaginatedQueryOrder`) come from the `query-criteria` package, and its Prisma converter from `query-criteria/prisma`. The port `CriteriaRepository<T>` (`src/domain/shared/contracts/`) and the `PaginatedQueryExecutor` (`src/application/shared/`) are project code:

```
src/domain/order/contracts/OrderRepository.ts  ← interface (port)
src/infrastructure/repositories/PostgresOrderRepository.ts  ← implementation
```

DI wires them in `src/infrastructure/di/containers/` with `named-di` (`DIContainer`, `DependencyContainer`, `registerByName` with named constants).

## Request Flow

```
Route                    → Controller           → UseCase              → Repository (interface)
infrastructure/routes/     infrastructure/         application/           domain/contracts/
OrderRoutes.ts             controllers/            order/                 OrderRepository.ts
                           OrderController.ts      CreateOrder.ts
                                                                        ↓ (DI resolves to)
                                                                        PostgresOrderRepository.ts
```

1. **Route** defines HTTP method, path and Zod schema validation with named contracts (`conventions.md` › Use Case Inputs 2, 7)
2. **Controller** extracts params, calls the use case, returns `.toJson()` on the result (typed `{Entity}Response`, ISO string dates)
3. **Use Case** orchestrates only (`conventions.md` › Use Cases Orchestrate).
4. **Repository** (Postgres impl) uses Prisma + centralized includes + mapper to hydrate the **whole aggregate** on load, and on `save(root)` persists the root and all its children in one transaction.
