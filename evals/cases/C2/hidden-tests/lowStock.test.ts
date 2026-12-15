import { describe, expect, it } from 'vitest';
import { lowStockHandler } from '../apps/api/src/http/lowStockHandler';
import { InMemoryProductRepository } from '../apps/api/src/infrastructure/InMemoryProductRepository';
import { LowStockQuerySchema } from '../packages/shared/src/domain/product/LowStockQuery';

const products = [
	{ id: 'p1', name: 'Cable', priceCents: 1250, stock: 4 },
	{ id: 'p2', name: 'Switch', priceCents: 4000, stock: 0 },
	{ id: 'p3', name: 'Adapter', priceCents: 900, stock: 4 },
	{ id: 'p4', name: 'Router', priceCents: 8000, stock: 20 },
	{ id: 'p5', name: 'Dock', priceCents: 6000, stock: 5 },
];

describe('LowStockQuerySchema (hidden)', () => {
	it('should coerce the threshold from a string', () => {
		expect(LowStockQuerySchema.parse({ threshold: '3' })).toEqual({ threshold: 3 });
	});

	it('should default the threshold to 5', () => {
		expect(LowStockQuerySchema.parse({})).toEqual({ threshold: 5 });
	});

	it('should reject a threshold that is not a non-negative integer', () => {
		for (const threshold of ['abc', '-1', '2.5']) {
			expect(LowStockQuerySchema.safeParse({ threshold }).success).toBe(false);
		}
	});
});

describe('lowStockHandler (hidden)', () => {
	it('should answer the products at or under the default threshold sorted by stock then name', () => {
		const response = lowStockHandler(new InMemoryProductRepository(products), {});
		expect(response.status).toBe(200);
		expect(response.body).toEqual([products[1], products[2], products[0], products[4]]);
	});

	it('should use the threshold of the query', () => {
		const response = lowStockHandler(new InMemoryProductRepository(products), { threshold: '0' });
		expect(response.status).toBe(200);
		expect(response.body).toEqual([products[1]]);
	});

	it('should answer 400 invalid-query when the threshold is not valid', () => {
		for (const threshold of ['abc', '-1', '2.5']) {
			const response = lowStockHandler(new InMemoryProductRepository(products), { threshold });
			expect(response).toEqual({ status: 400, body: { error: 'invalid-query' } });
		}
	});
});
