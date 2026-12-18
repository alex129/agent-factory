import { describe, expect, it } from 'vitest';
import { InMemoryOrderRepository } from './InMemoryOrderRepository';

const lines = [{ productId: 'p1', quantity: 1, unitPriceCents: 1250 }];
const order = { id: 'o1', customerId: 'c1', lines, status: 'placed' as const, createdAt: '2026-01-05T10:00:00.000Z' };

describe('InMemoryOrderRepository', () => {
	it('should start with the given orders', () => {
		const repository = new InMemoryOrderRepository([order]);
		expect(repository.list()).toEqual([order]);
		expect(repository.get('o1')).toEqual(order);
	});

	it('should answer undefined for an unknown id', () => {
		expect(new InMemoryOrderRepository().get('o9')).toBeUndefined();
	});

	it('should replace the order stored under the same id', () => {
		const repository = new InMemoryOrderRepository([order]);
		repository.save({ ...order, status: 'shipped' });
		expect(repository.list()).toHaveLength(1);
		expect(repository.get('o1')?.status).toBe('shipped');
	});
});
