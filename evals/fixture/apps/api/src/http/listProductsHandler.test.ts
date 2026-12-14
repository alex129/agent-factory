import { describe, expect, it } from 'vitest';
import { InMemoryProductRepository } from '../infrastructure/InMemoryProductRepository';
import { listProductsHandler } from './listProductsHandler';

describe('listProductsHandler', () => {
	it('should answer 200 with the products sorted by name', () => {
		const repository = new InMemoryProductRepository([
			{ id: 'p2', name: 'Switch', priceCents: 4000, stock: 1 },
			{ id: 'p1', name: 'Cable', priceCents: 1250, stock: 4 },
		]);
		const response = listProductsHandler(repository);
		expect(response.status).toBe(200);
		expect(response.body.map((product) => product.name)).toEqual(['Cable', 'Switch']);
	});
});
