import type { Product } from '@fixture/shared/domain/product/Product';
import type { ProductRepository } from '../application/ProductRepository';
import type { HttpResponse } from './HttpResponse';

export function listProductsHandler(repository: ProductRepository): HttpResponse<Product[]> {
	const products = repository.list().sort((first, second) => first.name.localeCompare(second.name));
	return { status: 200, body: products };
}
