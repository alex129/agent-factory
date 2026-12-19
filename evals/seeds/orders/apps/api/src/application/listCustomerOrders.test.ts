import { describe, expect, it } from 'vitest';
import { InMemoryOrderRepository } from '../infrastructure/InMemoryOrderRepository';
import { listCustomerOrders } from './listCustomerOrders';

const lines = [{ productId: 'p1', quantity: 1, unitPriceCents: 1250 }];
const order = (id: string, customerId: string, createdAt: string) => ({
	id,
	customerId,
	lines,
	status: 'placed' as const,
	createdAt,
});

describe('listCustomerOrders', () => {
	it('should list only the orders of the customer, newest first', () => {
		const repository = new InMemoryOrderRepository([
			order('o1', 'c1', '2026-01-01T10:00:00.000Z'),
			order('o2', 'c2', '2026-01-02T10:00:00.000Z'),
			order('o3', 'c1', '2026-01-03T10:00:00.000Z'),
		]);
		const result = listCustomerOrders(repository, 'c1');
		expect(result.orders.map((entry) => entry.id)).toEqual(['o3', 'o1']);
	});

	it('should list nothing for a customer without orders', () => {
		const repository = new InMemoryOrderRepository([order('o1', 'c1', '2026-01-01T10:00:00.000Z')]);
		expect(listCustomerOrders(repository, 'c9')).toEqual({ ok: true, orders: [] });
	});
});
