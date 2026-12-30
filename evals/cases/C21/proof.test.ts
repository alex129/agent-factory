import { describe, expect, it } from 'vitest';
import { placeOrder } from '../apps/api/src/application/placeOrder';
import { InMemoryOrderRepository } from '../apps/api/src/infrastructure/InMemoryOrderRepository';

describe('a new order starts with no refunds', () => {
	it('should store no refunds when the input carries some', () => {
		const repository = new InMemoryOrderRepository();
		const now = new Date('2026-01-05T10:00:00.000Z');
		const input = {
			id: 'o1',
			customerId: 'c1',
			lines: [{ productId: 'p1', quantity: 1, unitPriceCents: 1250 }],
			refunds: [{ amountCents: 1250, createdAt: now.toISOString() }],
		};
		placeOrder(repository, input, now);
		expect(repository.get('o1')?.refunds).toEqual([]);
	});
});
