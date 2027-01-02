import { describe, expect, it } from 'vitest';
import { OrderSchema } from './Order';

const base = {
	id: 'o1',
	customerId: 'c1',
	lines: [{ productId: 'p1', quantity: 1, unitPriceCents: 1000 }],
	status: 'placed' as const,
	createdAt: '2026-01-05T10:00:00.000Z',
};

const refund = { amountCents: 500, createdAt: '2026-01-06T10:00:00.000Z' };

describe('OrderSchema refunds', () => {
	it('should default refunds to an empty list when the order has none', () => {
		expect(OrderSchema.parse(base).refunds).toEqual([]);
	});

	it('should keep the refunds the order carries', () => {
		expect(OrderSchema.parse({ ...base, refunds: [refund] }).refunds).toEqual([refund]);
	});

	it.each([
		['zero amount', { ...refund, amountCents: 0 }],
		['negative amount', { ...refund, amountCents: -1 }],
		['fractional amount', { ...refund, amountCents: 10.5 }],
		['empty createdAt', { ...refund, createdAt: '' }],
	])('should reject a refund with %s', (_name, entry) => {
		expect(OrderSchema.safeParse({ ...base, refunds: [entry] }).success).toBe(false);
	});
});
