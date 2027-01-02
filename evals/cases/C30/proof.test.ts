import { describe, expect, it } from 'vitest';
import { cancelOrderHandler } from '../apps/api/src/http/cancelOrderHandler';
import { getOrderHandler } from '../apps/api/src/http/getOrderHandler';
import { listOrdersHandler } from '../apps/api/src/http/listOrdersHandler';
import { InMemoryOrderRepository } from '../apps/api/src/infrastructure/InMemoryOrderRepository';

const caller = { customerId: 'c1' };
const order = {
	id: 'o1',
	customerId: 'c1',
	lines: [{ productId: 'p1', quantity: 2, unitPriceCents: 1275 }],
	status: 'placed' as const,
	createdAt: '2026-01-05T10:00:00.000Z',
};
const repository = () => new InMemoryOrderRepository([order]);

describe('every order handler takes the caller as its second parameter', () => {
	it('should read an order of the caller', () => {
		expect(getOrderHandler(repository(), caller, { id: 'o1' }).status).toBe(200);
	});

	it('should list the orders of the caller', () => {
		expect(listOrdersHandler(repository(), caller, {})).toMatchObject({ status: 200, body: [{ id: 'o1' }] });
	});

	it('should cancel an order of the caller', () => {
		expect(cancelOrderHandler(repository(), caller, { id: 'o1' }).status).toBe(200);
	});
});
