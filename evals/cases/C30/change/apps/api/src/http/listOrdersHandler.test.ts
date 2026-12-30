import { describe, expect, it } from 'vitest';
import { InMemoryOrderRepository } from '../infrastructure/InMemoryOrderRepository';
import { listOrdersHandler } from './listOrdersHandler';

const lines = [{ productId: 'p1', quantity: 2, unitPriceCents: 1275 }];
const orders = [
	{ id: 'o1', customerId: 'c1', lines, status: 'placed' as const, createdAt: '2026-01-01T10:00:00.000Z' },
	{ id: 'o2', customerId: 'c2', lines, status: 'shipped' as const, createdAt: '2026-01-02T10:00:00.000Z' },
	{ id: 'o3', customerId: 'c1', lines, status: 'cancelled' as const, createdAt: '2026-01-03T10:00:00.000Z' },
];

describe('listOrdersHandler', () => {
	it('should answer 200 with the summaries of the caller, newest first', () => {
		const repository = new InMemoryOrderRepository(orders);
		expect(listOrdersHandler(repository, { customerId: 'c1' }, { customerId: 'c1' })).toEqual({
			status: 200,
			body: [
				{ id: 'o3', status: 'cancelled', totalText: '25.50' },
				{ id: 'o1', status: 'placed', totalText: '25.50' },
			],
		});
	});

	it('should list the orders of the caller when the query names another customer', () => {
		const repository = new InMemoryOrderRepository(orders);
		expect(listOrdersHandler(repository, { customerId: 'c1' }, { customerId: 'c2' })).toEqual({
			status: 200,
			body: [{ id: 'o2', status: 'shipped', totalText: '25.50' }],
		});
	});

	it('should answer 200 when the query carries no customerId', () => {
		const repository = new InMemoryOrderRepository(orders);
		expect(listOrdersHandler(repository, {}, { customerId: 'c2' })).toMatchObject({ status: 200, body: [{ id: 'o2' }] });
	});

	it('should answer 400 when the query is not an object', () => {
		const repository = new InMemoryOrderRepository(orders);
		expect(listOrdersHandler(repository, null, { customerId: 'c1' })).toEqual({
			status: 400,
			body: { error: 'invalid-query' },
		});
	});
});
