---
name: api-handlers
description: Use when creating or changing an API use case under apps/api/src/application, a repository adapter under apps/api/src/infrastructure or an HTTP handler under apps/api/src/http. Recipe for the rules in apps/api/docs/conventions.md.
---

# API Use Cases and Handlers

The rules live in `apps/api/docs/conventions.md`; this skill is the recipe that satisfies them.

## A use case

A function in `src/application/<name>.ts`; the repository is its first parameter and the result is a result object:

```ts
export type ReserveStockResult = { ok: true; product: Product } | { ok: false; error: 'not-found' | 'insufficient-stock' };

export function reserveStock(repository: ProductRepository, productId: string, quantity: number): ReserveStockResult {
	const product = repository.get(productId);
	if (product === undefined) return { ok: false, error: 'not-found' };
	if (product.stock < quantity) return { ok: false, error: 'insufficient-stock' };
	const reserved = { ...product, stock: product.stock - quantity };
	repository.save(reserved);
	return { ok: true, product: reserved };
}
```

## A handler

A function in `src/http/<name>Handler.ts` that parses its input with a shared schema and answers `{ status, body }`:

```ts
const parsed = LowStockQuerySchema.safeParse(query);
if (!parsed.success) return { status: 400, body: { error: 'invalid-query' } };
```

## Test

`<name>.test.ts` next to the file, with Vitest and `InMemoryProductRepository`.
