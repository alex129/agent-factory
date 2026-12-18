import { describe, expect, it } from 'vitest';
import { OrderSchema } from './Order';

const order = {
	id: 'o1',
	customerId: 'c1',
	lines: [{ productId: 'p1', quantity: 2, unitPriceCents: 1250 }],
	status: 'placed',
	createdAt: '2026-01-05T10:00:00.000Z',
};

describe('OrderSchema', () => {
	it('should accept a valid order', () => {
		expect(OrderSchema.safeParse(order).success).toBe(true);
	});

	it('should reject an order without lines', () => {
		expect(OrderSchema.safeParse({ ...order, lines: [] }).success).toBe(false);
	});

	it('should reject a line with a quantity that is not a positive integer', () => {
		const lines = [{ productId: 'p1', quantity: 0, unitPriceCents: 1250 }];
		expect(OrderSchema.safeParse({ ...order, lines }).success).toBe(false);
	});

	it('should reject a line with a negative unit price', () => {
		const lines = [{ productId: 'p1', quantity: 1, unitPriceCents: -1 }];
		expect(OrderSchema.safeParse({ ...order, lines }).success).toBe(false);
	});

	it('should reject an unknown status', () => {
		expect(OrderSchema.safeParse({ ...order, status: 'lost' }).success).toBe(false);
	});
});
