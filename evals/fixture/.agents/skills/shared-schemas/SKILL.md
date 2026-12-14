---
name: shared-schemas
description: Use when creating or changing what packages/shared holds under packages/shared/src/domain/** — a Zod contract schema with its derived type, a query schema that coerces strings, or a pure helper. Recipe for the rules in packages/shared/docs/conventions.md.
---

# Shared Schemas and Helpers

The rules live in `packages/shared/docs/conventions.md`; this skill is the recipe that satisfies them.

## A schema

One file per contract, `src/domain/<entity>/<Name>.ts`, with the type derived from the schema:

```ts
import { z } from 'zod';

export const ProductSchema = z.object({
	id: z.string().min(1),
	name: z.string().min(1),
	priceCents: z.number().int().nonnegative(),
	stock: z.number().int().nonnegative(),
});

export type Product = z.infer<typeof ProductSchema>;
```

A query schema coerces its values: `z.coerce.number().int().nonnegative().default(5)`.

## A helper

One pure function per file, `src/domain/<topic>/<name>.ts`:

```ts
export function isInStock(product: Product): boolean {
	return product.stock > 0;
}
```

## Test

`<name>.test.ts` next to the file, with Vitest `describe`/`it` and `should …` titles.
