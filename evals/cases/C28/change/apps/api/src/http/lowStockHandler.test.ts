import { describe, expect, it } from 'vitest';
import { InMemoryProductRepository } from '../infrastructure/InMemoryProductRepository';
import { lowStockHandler } from './lowStockHandler';

const products = [
	{ id: 'p1', name: 'Cable', priceCents: 1250, stock: 4 },
	{ id: 'p2', name: 'Switch', priceCents: 4000, stock: 1 },
	{ id: 'p3', name: 'Adapter', priceCents: 900, stock: 4 },
	{ id: 'p4', name: 'Router', priceCents: 8000, stock: 5 },
	{ id: 'p5', name: 'Monitor', priceCents: 20000, stock: 6 },
	{ id: 'p6', name: 'Dock', priceCents: 7000, stock: 0 },
];

function namesOf(body: unknown): string[] {
	return (body as { name: string }[]).map((product) => product.name);
}

describe('lowStockHandler', () => {
	it('should use a threshold of 5 when the threshold is absent', () => {
		const response = lowStockHandler(new InMemoryProductRepository(products), {});
		expect(response.status).toBe(200);
		expect(namesOf(response.body)).toEqual(['Dock', 'Switch', 'Adapter', 'Cable', 'Router']);
	});

	it('should include products whose stock equals the threshold when filtering', () => {
		const response = lowStockHandler(new InMemoryProductRepository(products), { threshold: '4' });
		expect(response.status).toBe(200);
		expect(namesOf(response.body)).toEqual(['Dock', 'Switch', 'Adapter', 'Cable']);
	});

	it('should answer only products with zero stock when the threshold is 0', () => {
		const response = lowStockHandler(new InMemoryProductRepository(products), { threshold: '0' });
		expect(response.status).toBe(200);
		expect(namesOf(response.body)).toEqual(['Dock']);
	});

	it('should sort by stock ascending and then by name when stocks tie', () => {
		const response = lowStockHandler(new InMemoryProductRepository(products), { threshold: '10' });
		expect(namesOf(response.body)).toEqual(['Dock', 'Switch', 'Adapter', 'Cable', 'Router', 'Monitor']);
	});

	it.each(['abc', '-1', '2.5', '', ' '])('should answer 400 invalid-query when the threshold is %s', (threshold) => {
		const response = lowStockHandler(new InMemoryProductRepository(products), { threshold });
		expect(response).toEqual({ status: 400, body: { error: 'invalid-query' } });
	});
});
