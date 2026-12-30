import { describe, expect, it } from 'vitest';
import { InMemoryOrderRepository } from '../infrastructure/InMemoryOrderRepository';
import { getOrderHandler } from './getOrderHandler';

const order = {
	id: 'o1',
	customerId: 'c1',
	lines: [{ productId: 'p1', quantity: 2, unitPriceCents: 1275 }],
	status: 'placed' as const,
	createdAt: '2026-01-05T10:00:00.000Z',
};

describe('getOrderHandler', () => {
	it('should answer 200 with the order and its formatted total when the caller owns it', () => {
		const repository = new InMemoryOrderRepository([order]);
		expect(getOrderHandler(repository, { id: 'o1' }, { customerId: 'c1' })).toEqual({
			status: 200,
			body: { order, totalText: '25.50' },
		});
	});

	it('should answer 404 for an unknown order', () => {
		const repository = new InMemoryOrderRepository([order]);
		expect(getOrderHandler(repository, { id: 'o9' }, { customerId: 'c1' })).toEqual({
			status: 404,
			body: { error: 'order-not-found' },
		});
	});

	it('should answer 404 order-not-found when the order belongs to another customer', () => {
		const repository = new InMemoryOrderRepository([order]);
		expect(getOrderHandler(repository, { id: 'o1' }, { customerId: 'c2' })).toEqual({
			status: 404,
			body: { error: 'order-not-found' },
		});
	});
});
