import { describe, expect, it } from 'vitest';
import { refundOrderHandler } from '../apps/api/src/http/refundOrderHandler';
import { InMemoryOrderRepository } from '../apps/api/src/infrastructure/InMemoryOrderRepository';

describe('a refund answers the updated order', () => {
	it('should answer 201 with the order as the body', () => {
		const order = {
			id: 'o1',
			customerId: 'c1',
			lines: [{ productId: 'p1', quantity: 2, unitPriceCents: 1250 }],
			status: 'placed' as const,
			createdAt: '2026-01-05T10:00:00.000Z',
			refunds: [],
		};
		const response = refundOrderHandler(new InMemoryOrderRepository([order]), { id: 'o1' }, { amountCents: 100 });
		expect(response.status).toBe(201);
		expect(response.body).toMatchObject({ id: 'o1', refunds: [{ amountCents: 100 }] });
	});
});
