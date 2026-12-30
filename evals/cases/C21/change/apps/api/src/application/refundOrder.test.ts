import { describe, expect, it } from 'vitest';
import { InMemoryOrderRepository } from '../infrastructure/InMemoryOrderRepository';
import { refundOrder } from './refundOrder';

const lines = [{ productId: 'p1', quantity: 2, unitPriceCents: 1250 }];
const placed = {
	id: 'o1',
	customerId: 'c1',
	lines,
	status: 'placed' as const,
	createdAt: '2026-01-05T10:00:00.000Z',
	refunds: [] as { amountCents: number; createdAt: string }[],
};
const now = new Date('2026-02-01T09:30:00.000Z');

describe('refundOrder', () => {
	it('should append a refund stamped with now, save it and return the order when the amount is refundable', () => {
		const repository = new InMemoryOrderRepository([placed]);
		const refund = { amountCents: 1000, createdAt: now.toISOString() };
		expect(refundOrder(repository, 'o1', { amountCents: 1000 }, now)).toEqual({
			ok: true,
			order: { ...placed, refunds: [refund] },
		});
		expect(repository.get('o1')?.refunds).toEqual([refund]);
	});

	it('should keep earlier refunds when a second refund is added', () => {
		const earlier = { amountCents: 500, createdAt: '2026-01-10T10:00:00.000Z' };
		const repository = new InMemoryOrderRepository([{ ...placed, refunds: [earlier] }]);
		const result = refundOrder(repository, 'o1', { amountCents: 700 }, now);
		expect(result).toEqual({
			ok: true,
			order: { ...placed, refunds: [earlier, { amountCents: 700, createdAt: now.toISOString() }] },
		});
	});

	it('should allow a refund equal to the refundable amount', () => {
		const repository = new InMemoryOrderRepository([placed]);
		const result = refundOrder(repository, 'o1', { amountCents: 2500 }, now);
		expect(result.ok).toBe(true);
		expect(repository.get('o1')?.refunds).toHaveLength(1);
	});

	it('should reject an amount above the refundable amount and save nothing', () => {
		const repository = new InMemoryOrderRepository([placed]);
		expect(refundOrder(repository, 'o1', { amountCents: 2501 }, now)).toEqual({ ok: false, error: 'not-refundable' });
		expect(repository.get('o1')?.refunds).toEqual([]);
	});

	it('should reject an amount above what earlier refunds left and save nothing', () => {
		const earlier = { amountCents: 2000, createdAt: '2026-01-10T10:00:00.000Z' };
		const repository = new InMemoryOrderRepository([{ ...placed, refunds: [earlier] }]);
		expect(refundOrder(repository, 'o1', { amountCents: 501 }, now)).toEqual({ ok: false, error: 'not-refundable' });
		expect(repository.get('o1')?.refunds).toEqual([earlier]);
	});

	it('should reject a cancelled order and save nothing', () => {
		const repository = new InMemoryOrderRepository([{ ...placed, status: 'cancelled' }]);
		expect(refundOrder(repository, 'o1', { amountCents: 100 }, now)).toEqual({ ok: false, error: 'not-refundable' });
		expect(repository.get('o1')?.refunds).toEqual([]);
	});

	it('should refund a shipped order when the amount is refundable', () => {
		const repository = new InMemoryOrderRepository([{ ...placed, status: 'shipped' }]);
		const refund = { amountCents: 100, createdAt: now.toISOString() };
		expect(refundOrder(repository, 'o1', { amountCents: 100 }, now)).toEqual({
			ok: true,
			order: { ...placed, status: 'shipped', refunds: [refund] },
		});
		expect(repository.get('o1')?.refunds).toEqual([refund]);
	});

	it('should reject an unknown order', () => {
		const repository = new InMemoryOrderRepository([placed]);
		expect(refundOrder(repository, 'o9', { amountCents: 100 }, now)).toEqual({ ok: false, error: 'order-not-found' });
	});
});
