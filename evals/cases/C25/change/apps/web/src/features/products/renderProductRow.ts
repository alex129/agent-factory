import { formatPrice } from '@fixture/shared/domain/money/formatPrice';
import type { Product } from '@fixture/shared/domain/product/Product';

const LOW_STOCK_LIMIT = 5;

function stockLabel(stock: number): string {
	if (stock === 0) {
		return ' [Out of stock]';
	}
	if (stock <= LOW_STOCK_LIMIT) {
		return ` [Low stock: ${stock}]`;
	}
	return '';
}

export function renderProductRow(product: Product): string {
	return `${product.name} - ${formatPrice(product.priceCents)}${stockLabel(product.stock)}`;
}
