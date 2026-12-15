import { describe, expect, it } from 'vitest';
import { InMemoryProductRepository } from '../infrastructure/InMemoryProductRepository';
import { reserveStock } from './reserveStock';

const cable = { id: 'p1', name: 'Cable', priceCents: 1250, stock: 4 };

describe('reserveStock', () => {
	it('should decrease the stock of the product when enough is left', () => {
		const repository = new InMemoryProductRepository([cable]);
		const result = reserveStock(repository, 'p1', 3);
		expect(result).toEqual({ ok: true, product: { ...cable, stock: 1 } });
		expect(repository.get('p1')?.stock).toBe(1);
	});

	it('should reject a reservation above the stock', () => {
		const repository = new InMemoryProductRepository([cable]);
		expect(reserveStock(repository, 'p1', 5)).toEqual({ ok: false, error: 'insufficient-stock' });
		expect(repository.get('p1')?.stock).toBe(4);
	});

	it('should reject an unknown product', () => {
		const repository = new InMemoryProductRepository([cable]);
		expect(reserveStock(repository, 'p9', 1)).toEqual({ ok: false, error: 'not-found' });
	});

	it('should reject a quantity that is not a positive integer', () => {
		const repository = new InMemoryProductRepository([cable]);
		expect(reserveStock(repository, 'p1', 0)).toEqual({ ok: false, error: 'invalid-quantity' });
	});
});
