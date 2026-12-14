import { formatPrice } from '@fixture/shared/domain/money/formatPrice';
import type { Product } from '@fixture/shared/domain/product/Product';

export function renderProductRow(product: Product): string {
	return `${product.name} - ${formatPrice(product.priceCents)}`;
}
