---
name: web-views
description: Use when creating or changing a web view under apps/web/src/features, a pure function that turns data into the text a screen renders. Recipe for the rules in apps/web/docs/conventions.md.
---

# Web Views

The rules live in `apps/web/docs/conventions.md`; this skill is the recipe that satisfies them.

## A view

A pure function in `src/features/<feature>/<name>.ts` that takes data and returns a string; prices go through the shared formatter:

```ts
import { formatPrice } from '@fixture/shared/domain/money/formatPrice';
import type { Product } from '@fixture/shared/domain/product/Product';

export function renderProductRow(product: Product): string {
	return `${product.name} - ${formatPrice(product.priceCents)}`;
}
```

## Test

`<name>.test.ts` next to the file, with Vitest `describe`/`it` and `should …` titles.
