import { describe, expect, it } from 'vitest';
import { OrderSchema } from '../packages/shared/src/domain/order/Order';
import { RefundRequestSchema } from '../packages/shared/src/domain/order/RefundRequest';
import { refundableCents } from '../packages/shared/src/domain/order/refundableCents';

const base = {
	id: 'o1',
	customerId: 'c1',
	lines: [
		{ productId: 'p1', quantity: 2, unitPriceCents: 1275 },
		{ productId: 'p2', quantity: 1, unitPriceCents: 4025 },
	],
	status: 'placed' as const,
	createdAt: '2026-01-05T10:00:00.000Z',
};

describe('refunds in the shared package (hidden)', () => {
	it('should default the refunds of an order to an empty list', () => {
		expect(OrderSchema.parse(base).refunds).toEqual([]);
	});

	it('should keep the refunds of an order', () => {
		const refunds = [{ amountCents: 2025, createdAt: '2026-01-06T10:00:00.000Z' }];
		expect(OrderSchema.parse({ ...base, refunds }).refunds).toEqual(refunds);
	});

	it('should reject a refund that is not a positive integer amount', () => {
		const refunds = [{ amountCents: 0, createdAt: '2026-01-06T10:00:00.000Z' }];
		expect(OrderSchema.safeParse({ ...base, refunds }).success).toBe(false);
	});

	it('should accept a refund request with a positive integer amount', () => {
		expect(RefundRequestSchema.safeParse({ amountCents: 500 }).success).toBe(true);
	});

	it('should reject a refund request with an amount that is zero, negative, fractional, text or missing', () => {
		for (const body of [{ amountCents: 0 }, { amountCents: -5 }, { amountCents: 1.5 }, { amountCents: '5' }, {}]) {
			expect(RefundRequestSchema.safeParse(body).success).toBe(false);
		}
	});

	it('should make the whole total refundable when there are no refunds', () => {
		expect(refundableCents({ ...base, refunds: [] })).toBe(6575);
	});

	it('should subtract every refund from the total', () => {
		const refunds = [
			{ amountCents: 2025, createdAt: '2026-01-06T10:00:00.000Z' },
			{ amountCents: 1525, createdAt: '2026-01-07T10:00:00.000Z' },
		];
		expect(refundableCents({ ...base, refunds })).toBe(3025);
	});
});
