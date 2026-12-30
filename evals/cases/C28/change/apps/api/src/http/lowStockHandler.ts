import { LowStockQuerySchema } from '@fixture/shared/domain/product/LowStockQuery';
import type { Product } from '@fixture/shared/domain/product/Product';
import type { ProductRepository } from '../application/ProductRepository';
import type { HttpResponse } from './HttpResponse';

export function lowStockHandler(
	repository: ProductRepository,
	query: Record<string, string | undefined>,
): HttpResponse<Product[] | { error: 'invalid-query' }> {
	const parsed = LowStockQuerySchema.safeParse(query);
	if (!parsed.success) return { status: 400, body: { error: 'invalid-query' } };
	const products = repository
		.list()
		.filter((product) => product.stock <= parsed.data.threshold)
		.sort((first, second) => first.stock - second.stock || first.name.localeCompare(second.name));
	return { status: 200, body: products };
}
