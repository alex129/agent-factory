import { describe, expect, it } from 'vitest';
import { InMemoryOrderRepository } from '../infrastructure/InMemoryOrderRepository';
import { getOrderHandler } from './getOrderHandler';

const order = {
	id: 'o1',
	customerId: 'c1',
	lines: [{ productId: 'p1', quantity: 2, unitPriceCents: 1275 }],
	status: 'placed' as const,
	currency: 'EUR' as const,
	createdAt: '2026-01-05T10:00:00.000Z',
};

describe('getOrderHandler', () => {
	it('should answer 200 with the order and its formatted total with the currency', () => {
		const repository = new InMemoryOrderRepository([order]);
		expect(getOrderHandler(repository, { id: 'o1' })).toEqual({
			status: 200,
			body: { order, totalText: '25.50 EUR' },
		});
	});

	it('should show USD in the total when the order currency is USD', () => {
		const usd = { ...order, currency: 'USD' as const };
		const repository = new InMemoryOrderRepository([usd]);
		expect(getOrderHandler(repository, { id: 'o1' })).toEqual({
			status: 200,
			body: { order: usd, totalText: '25.50 USD' },
		});
	});

	it('should answer 404 for an unknown order', () => {
		const repository = new InMemoryOrderRepository([order]);
		expect(getOrderHandler(repository, { id: 'o9' })).toEqual({ status: 404, body: { error: 'order-not-found' } });
	});
});
