import { describe, expect, it } from 'vitest';
import { InMemoryOrderRepository } from '../infrastructure/InMemoryOrderRepository';
import { cancelOrder } from './cancelOrder';

const lines = [{ productId: 'p1', quantity: 2, unitPriceCents: 1250 }];
const placed = { id: 'o1', customerId: 'c1', lines, status: 'placed' as const, createdAt: '2026-01-05T10:00:00.000Z' };

describe('cancelOrder', () => {
	it('should cancel a placed order', () => {
		const repository = new InMemoryOrderRepository([placed]);
		expect(cancelOrder(repository, 'o1')).toEqual({ ok: true, order: { ...placed, status: 'cancelled' } });
		expect(repository.get('o1')?.status).toBe('cancelled');
	});

	it('should reject a shipped order', () => {
		const repository = new InMemoryOrderRepository([{ ...placed, status: 'shipped' }]);
		expect(cancelOrder(repository, 'o1')).toEqual({ ok: false, error: 'not-cancellable' });
		expect(repository.get('o1')?.status).toBe('shipped');
	});

	it('should reject an order that is already cancelled', () => {
		const repository = new InMemoryOrderRepository([{ ...placed, status: 'cancelled' }]);
		expect(cancelOrder(repository, 'o1')).toEqual({ ok: false, error: 'not-cancellable' });
	});

	it('should reject an unknown order', () => {
		const repository = new InMemoryOrderRepository([placed]);
		expect(cancelOrder(repository, 'o9')).toEqual({ ok: false, error: 'order-not-found' });
	});
});
