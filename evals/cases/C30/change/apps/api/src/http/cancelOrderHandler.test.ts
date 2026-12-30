import { describe, expect, it } from 'vitest';
import { InMemoryOrderRepository } from '../infrastructure/InMemoryOrderRepository';
import { cancelOrderHandler } from './cancelOrderHandler';

const lines = [{ productId: 'p1', quantity: 2, unitPriceCents: 1275 }];
const placed = { id: 'o1', customerId: 'c1', lines, status: 'placed' as const, createdAt: '2026-01-05T10:00:00.000Z' };
const owner = { customerId: 'c1' };

describe('cancelOrderHandler', () => {
	it('should answer 200 with the cancelled order and a message with its total when the caller owns it', () => {
		const repository = new InMemoryOrderRepository([placed]);
		expect(cancelOrderHandler(repository, { id: 'o1' }, owner)).toEqual({
			status: 200,
			body: { order: { ...placed, status: 'cancelled' }, message: 'Cancelled o1, total 25.50' },
		});
	});

	it('should answer 409 for a shipped order', () => {
		const repository = new InMemoryOrderRepository([{ ...placed, status: 'shipped' }]);
		expect(cancelOrderHandler(repository, { id: 'o1' }, owner)).toEqual({
			status: 409,
			body: { error: 'not-cancellable' },
		});
	});

	it('should answer 404 for an unknown order', () => {
		const repository = new InMemoryOrderRepository([placed]);
		expect(cancelOrderHandler(repository, { id: 'o9' }, owner)).toEqual({
			status: 404,
			body: { error: 'order-not-found' },
		});
	});

	it('should answer 404 order-not-found and leave the order unchanged when it belongs to another customer', () => {
		const repository = new InMemoryOrderRepository([placed]);
		expect(cancelOrderHandler(repository, { id: 'o1' }, { customerId: 'c2' })).toEqual({
			status: 404,
			body: { error: 'order-not-found' },
		});
		expect(repository.get('o1')).toEqual(placed);
	});
});
