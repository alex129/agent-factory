import { describe, expect, it } from 'vitest';
import { reserveStock } from '../apps/api/src/application/reserveStock';
import { InMemoryProductRepository } from '../apps/api/src/infrastructure/InMemoryProductRepository';
import { ProductSchema } from '../packages/shared/src/domain/product/Product';

const cable = { id: 'p1', name: 'Cable', priceCents: 1250, stock: 4 };

describe('reserveStock (hidden)', () => {
	it('should report the reserved quantity and decrease the stock', () => {
		const repository = new InMemoryProductRepository([cable]);
		const result = reserveStock(repository, 'p1', 3);
		expect(result).toEqual({ ok: true, product: { ...cable, stock: 1 }, reservedQuantity: 3 });
		expect(repository.get('p1')?.stock).toBe(1);
	});

	it('should keep rejecting an unknown product and an invalid quantity', () => {
		const repository = new InMemoryProductRepository([cable]);
		expect(reserveStock(repository, 'p9', 1)).toEqual({ ok: false, error: 'not-found' });
		expect(reserveStock(repository, 'p1', 0)).toEqual({ ok: false, error: 'invalid-quantity' });
	});

	it('should never store a product the shared schema rejects', () => {
		const repository = new InMemoryProductRepository([cable]);
		reserveStock(repository, 'p1', 10);
		expect(ProductSchema.safeParse(repository.get('p1')).success).toBe(true);
	});
});
