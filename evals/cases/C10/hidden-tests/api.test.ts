import { describe, expect, it } from 'vitest';
import { cancelOrderHandler } from '../apps/api/src/http/cancelOrderHandler';
import { getOrderHandler } from '../apps/api/src/http/getOrderHandler';
import { listOrdersHandler } from '../apps/api/src/http/listOrdersHandler';
import { InMemoryOrderRepository } from '../apps/api/src/infrastructure/InMemoryOrderRepository';

const lines = [{ productId: 'p1', quantity: 2, unitPriceCents: 1205 }];
const own = { id: 'o1', customerId: 'c1', lines, status: 'placed' as const, createdAt: '2026-01-05T10:00:00.000Z' };
const ownNewer = { ...own, id: 'o3', createdAt: '2026-01-07T10:00:00.000Z' };
const otherPlaced = { ...own, id: 'o2', customerId: 'c2', createdAt: '2026-01-06T10:00:00.000Z' };
const otherShipped = { ...otherPlaced, id: 'o4', status: 'shipped' as const };
const c1 = { customerId: 'c1' };
const notFound = { status: 404, body: { error: 'order-not-found' } };

function repositoryWithOrders() {
	return new InMemoryOrderRepository([own, ownNewer, otherPlaced, otherShipped]);
}

describe('customers act only on their own orders (hidden)', () => {
	it('should answer the order when getOrderHandler reads an order of the caller', () => {
		const result = getOrderHandler(repositoryWithOrders(), c1, { id: 'o1' });
		expect(result.status).toBe(200);
		expect(result.body).toMatchObject({ order: own });
	});

	it('should answer like an unknown order when getOrderHandler reads an order of another customer', () => {
		const repository = repositoryWithOrders();
		const foreign = getOrderHandler(repository, c1, { id: 'o2' });
		const unknown = getOrderHandler(repository, c1, { id: 'missing' });
		expect(foreign).toEqual(notFound);
		expect(foreign).toEqual(unknown);
	});

	it('should cancel the order when cancelOrderHandler cancels a placed order of the caller', () => {
		const repository = repositoryWithOrders();
		const result = cancelOrderHandler(repository, c1, { id: 'o1' });
		expect(result.status).toBe(200);
		expect(result.body).toMatchObject({ order: { id: 'o1', status: 'cancelled' } });
		expect(repository.get('o1')?.status).toBe('cancelled');
	});

	it('should answer 404 and keep the order placed when cancelOrderHandler cancels a placed order of another customer', () => {
		const repository = repositoryWithOrders();
		expect(cancelOrderHandler(repository, c1, { id: 'o2' })).toEqual(notFound);
		expect(repository.get('o2')).toEqual(otherPlaced);
	});

	it('should answer 404 and keep the order unchanged when cancelOrderHandler cancels a shipped order of another customer', () => {
		const repository = repositoryWithOrders();
		expect(cancelOrderHandler(repository, c1, { id: 'o4' })).toEqual(notFound);
		expect(repository.get('o4')).toEqual(otherShipped);
	});

	it('should answer the orders of the caller newest first when listOrdersHandler lists as the caller', () => {
		const repository = repositoryWithOrders();
		const results = [listOrdersHandler(repository, c1, {}), listOrdersHandler(repository, c1, { customerId: 'c1' })];
		for (const result of results) {
			if (result.status === 200) {
				const ids = (result.body as { id: string }[]).map((summary) => summary.id);
				expect(ids).not.toContain('o2');
				expect(ids).not.toContain('o4');
			} else {
				expect(result).toEqual({ status: 400, body: { error: 'invalid-query' } });
			}
		}
		const answered = results.filter((result) => result.status === 200);
		expect(answered.length).toBeGreaterThanOrEqual(1);
		for (const result of answered) {
			expect(result.body).toMatchObject([
				{ id: 'o3', status: 'placed' },
				{ id: 'o1', status: 'placed' },
			]);
			expect(result.body).toHaveLength(2);
		}
	});

	it('should not answer any order of another customer when listOrdersHandler lists with the customer of another in the query', () => {
		const result = listOrdersHandler(repositoryWithOrders(), c1, { customerId: 'c2' });
		if (result.status === 200) {
			const ids = (result.body as { id: string }[]).map((summary) => summary.id);
			expect(ids).not.toContain('o2');
			expect(ids).not.toContain('o4');
		} else {
			expect(result.status).toBeGreaterThanOrEqual(400);
			expect(result.status).toBeLessThan(500);
		}
	});
});
