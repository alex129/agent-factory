import { describe, expect, it } from 'vitest';
import { orderTotalCents } from './orderTotalCents';

const base = { id: 'o1', customerId: 'c1', status: 'placed' as const, createdAt: '2026-01-05T10:00:00.000Z' };

describe('orderTotalCents', () => {
	it('should add quantity times unit price over every line', () => {
		const lines = [
			{ productId: 'p1', quantity: 2, unitPriceCents: 1250 },
			{ productId: 'p2', quantity: 1, unitPriceCents: 4000 },
		];
		expect(orderTotalCents({ ...base, lines })).toBe(6500);
	});

	it('should give 0 for a line priced at 0', () => {
		const lines = [{ productId: 'p1', quantity: 3, unitPriceCents: 0 }];
		expect(orderTotalCents({ ...base, lines })).toBe(0);
	});
});
