import { describe, expect, it } from 'vitest';
import { InMemoryOrderRepository } from '../infrastructure/InMemoryOrderRepository';
import { cancelOrderHandler } from './cancelOrderHandler';

const lines = [{ productId: 'p1', quantity: 2, unitPriceCents: 1275 }];
const placed = {
	id: 'o1',
	customerId: 'c1',
	lines,
	status: 'placed' as const,
	currency: 'EUR' as const,
	createdAt: '2026-01-05T10:00:00.000Z',
};

describe('cancelOrderHandler', () => {
	it('should answer 200 with the cancelled order and a message with its total and currency', () => {
		const repository = new InMemoryOrderRepository([placed]);
		expect(cancelOrderHandler(repository, { id: 'o1' })).toEqual({
			status: 200,
			body: { order: { ...placed, status: 'cancelled' }, message: 'Cancelled o1, total 25.50 EUR' },
		});
	});

	it('should show USD in the message when the order currency is USD', () => {
		const repository = new InMemoryOrderRepository([{ ...placed, currency: 'USD' }]);
		expect(cancelOrderHandler(repository, { id: 'o1' })).toMatchObject({
			status: 200,
			body: { message: 'Cancelled o1, total 25.50 USD' },
		});
	});

	it('should answer 409 for a shipped order', () => {
		const repository = new InMemoryOrderRepository([{ ...placed, status: 'shipped' }]);
		expect(cancelOrderHandler(repository, { id: 'o1' })).toEqual({ status: 409, body: { error: 'not-cancellable' } });
	});

	it('should answer 404 for an unknown order', () => {
		const repository = new InMemoryOrderRepository([placed]);
		expect(cancelOrderHandler(repository, { id: 'o9' })).toEqual({ status: 404, body: { error: 'order-not-found' } });
	});
});
