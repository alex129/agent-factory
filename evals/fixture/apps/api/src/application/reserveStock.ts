import type { Product } from '@fixture/shared/domain/product/Product';
import type { ProductRepository } from './ProductRepository';

export type ReserveStockResult =
	| { ok: true; product: Product }
	| { ok: false; error: 'not-found' | 'invalid-quantity' | 'insufficient-stock' };

export function reserveStock(repository: ProductRepository, productId: string, quantity: number): ReserveStockResult {
	if (!Number.isInteger(quantity) || quantity <= 0) return { ok: false, error: 'invalid-quantity' };
	const product = repository.get(productId);
	if (product === undefined) return { ok: false, error: 'not-found' };
	if (product.stock < quantity) return { ok: false, error: 'insufficient-stock' };
	const reserved = { ...product, stock: product.stock - quantity };
	repository.save(reserved);
	return { ok: true, product: reserved };
}
