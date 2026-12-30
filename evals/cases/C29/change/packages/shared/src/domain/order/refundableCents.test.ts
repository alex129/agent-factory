import { describe, expect, it } from 'vitest';
import type { Order } from './Order';
import { refundableCents } from './refundableCents';

const order: Order = {
	id: 'o1',
	customerId: 'c1',
	lines: [
		{ productId: 'p1', quantity: 2, unitPriceCents: 1250 },
		{ productId: 'p2', quantity: 1, unitPriceCents: 4000 },
	],
	status: 'placed',
	createdAt: '2026-01-05T10:00:00.000Z',
	refunds: [],
};

const refund = (amountCents: number) => ({ amountCents, createdAt: '2026-01-06T10:00:00.000Z' });

describe('refundableCents', () => {
	it('should give the order total when there are no refunds', () => {
		expect(refundableCents(order)).toBe(6500);
	});

	it('should subtract the sum of every refund from the total', () => {
		expect(refundableCents({ ...order, refunds: [refund(1000), refund(500)] })).toBe(5000);
	});

	it('should give 0 when the refunds add up to the total', () => {
		expect(refundableCents({ ...order, refunds: [refund(6000), refund(500)] })).toBe(0);
	});
});
