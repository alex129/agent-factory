import { formatPrice } from '@fixture/shared/domain/money/formatPrice';
import type { Product } from '@fixture/shared/domain/product/Product';
import { theme } from '../../theme';

function renderRow(product: Product): string {
	const status = product.stock === 0 ? '<span role="status" class="status">Out of stock</span>' : '';
	return `<li><span class="name">${product.name}</span>${status}<span class="price" data-testid="price">${formatPrice(product.priceCents)}</span></li>`;
}

function renderBody(products: Product[]): string {
	if (products.length === 0) {
		return '<p class="empty">No products yet</p>';
	}
	return `<ul>\n${products.map(renderRow).join('\n')}\n</ul>`;
}

export function renderProductListPage(products: Product[]): string {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Products</title>
<style>
${theme}
body { margin: 0; padding: var(--space-lg); color: var(--color-text); background: var(--color-background); font-family: Arial, sans-serif; }
h1 { margin: 0 0 var(--space-md); }
ul { list-style: none; margin: 0; padding: 0; }
li { display: flex; align-items: center; gap: var(--space-md); padding: var(--space-md) 0; border-bottom: thin solid var(--color-border); }
.price { margin-left: auto; text-align: right; }
.status { color: var(--color-danger); }
.empty { margin: var(--space-lg) 0 0; color: var(--color-muted); }
</style>
</head>
<body>
<h1>Products</h1>
${renderBody(products)}
</body>
</html>`;
}
