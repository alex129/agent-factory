import { describe, expect, it } from 'vitest';
import { InMemoryOrderRepository } from '../infrastructure/InMemoryOrderRepository';
import { placeOrder } from './placeOrder';

const now = new Date('2026-01-05T10:00:00.000Z');
const input = { id: 'o1', customerId: 'c1', lines: [{ productId: 'p1', quantity: 2, unitPriceCents: 1250 }] };

describe('placeOrder', () => {
	it('should store a placed order stamped with the given time', () => {
		const repository = new InMemoryOrderRepository();
		const result = placeOrder(repository, input, now);
		expect(result).toEqual({
			ok: true,
			order: { ...input, status: 'placed', createdAt: now.toISOString(), refunds: [] },
		});
		expect(repository.get('o1')?.status).toBe('placed');
	});

	it('should start with no refunds when the input carries some', () => {
		const repository = new InMemoryOrderRepository();
		const carried = { ...input, refunds: [{ amountCents: 100, createdAt: now.toISOString() }] };
		placeOrder(repository, carried, now);
		expect(repository.get('o1')?.refunds).toEqual([]);
	});

	it('should reject an order without lines', () => {
		const repository = new InMemoryOrderRepository();
		expect(placeOrder(repository, { ...input, lines: [] }, now)).toEqual({ ok: false, error: 'invalid-order' });
		expect(repository.list()).toEqual([]);
	});

	it('should reject an order whose id is already stored', () => {
		const repository = new InMemoryOrderRepository();
		placeOrder(repository, input, now);
		expect(placeOrder(repository, input, now)).toEqual({ ok: false, error: 'duplicate-order' });
		expect(repository.list()).toHaveLength(1);
	});
});
