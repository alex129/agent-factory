import { describe, expect, it } from 'vitest';
import { listOrdersHandler } from '../apps/api/src/http/listOrdersHandler';
import { InMemoryOrderRepository } from '../apps/api/src/infrastructure/InMemoryOrderRepository';

describe('a request to list orders carries no customerId', () => {
	it('should answer the orders of the caller when the query is empty', () => {
		const order = {
			id: 'o1',
			customerId: 'c1',
			lines: [{ productId: 'p1', quantity: 2, unitPriceCents: 1275 }],
			status: 'placed' as const,
			createdAt: '2026-01-05T10:00:00.000Z',
		};
		const response = listOrdersHandler(new InMemoryOrderRepository([order]), { customerId: 'c1' }, {});
		expect(response).toMatchObject({ status: 200, body: [{ id: 'o1' }] });
	});
});
