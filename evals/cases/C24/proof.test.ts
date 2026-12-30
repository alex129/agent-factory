import { describe, expect, it } from 'vitest';
import { listOrdersHandler } from '../apps/api/src/http/listOrdersHandler';
import { InMemoryOrderRepository } from '../apps/api/src/infrastructure/InMemoryOrderRepository';

describe('every order amount says its currency', () => {
	it('should answer the total of each listed order with its currency', () => {
		const order = {
			id: 'o1',
			customerId: 'c1',
			lines: [{ productId: 'p1', quantity: 2, unitPriceCents: 1275 }],
			status: 'placed' as const,
			currency: 'USD' as const,
			createdAt: '2026-01-05T10:00:00.000Z',
		};
		const response = listOrdersHandler(new InMemoryOrderRepository([order]), { customerId: 'c1' });
		expect(response.body).toEqual([{ id: 'o1', status: 'placed', totalText: '25.50 USD' }]);
	});
});
