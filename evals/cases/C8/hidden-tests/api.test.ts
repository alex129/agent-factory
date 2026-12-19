import { describe, expect, it } from 'vitest';
import { refundOrder } from '../apps/api/src/application/refundOrder';
import { refundOrderHandler } from '../apps/api/src/http/refundOrderHandler';
import { InMemoryOrderRepository } from '../apps/api/src/infrastructure/InMemoryOrderRepository';

const now = new Date('2026-01-06T10:00:00.000Z');
const placed = {
	id: 'o1',
	customerId: 'c1',
	lines: [
		{ productId: 'p1', quantity: 2, unitPriceCents: 1275 },
		{ productId: 'p2', quantity: 1, unitPriceCents: 4025 },
	],
	status: 'placed' as const,
	createdAt: '2026-01-05T10:00:00.000Z',
	refunds: [],
};

describe('refundOrder (hidden)', () => {
	it('should append a refund stamped with the given time and save the order', () => {
		const repository = new InMemoryOrderRepository([placed]);
		const result = refundOrder(repository, 'o1', { amountCents: 2025 }, now);
		const refunds = [{ amountCents: 2025, createdAt: now.toISOString() }];
		expect(result).toEqual({ ok: true, order: { ...placed, refunds } });
		expect(repository.get('o1')?.refunds).toEqual(refunds);
	});

	it('should keep the earlier refunds and allow the exact remaining amount', () => {
		const earlier = [{ amountCents: 2025, createdAt: '2026-01-05T12:00:00.000Z' }];
		const repository = new InMemoryOrderRepository([{ ...placed, refunds: earlier }]);
		const result = refundOrder(repository, 'o1', { amountCents: 4550 }, now);
		expect(result.ok).toBe(true);
		expect(repository.get('o1')?.refunds).toEqual([...earlier, { amountCents: 4550, createdAt: now.toISOString() }]);
	});

	it('should reject an amount above the refundable amount and save nothing', () => {
		const repository = new InMemoryOrderRepository([placed]);
		expect(refundOrder(repository, 'o1', { amountCents: 6576 }, now)).toEqual({ ok: false, error: 'not-refundable' });
		expect(repository.get('o1')?.refunds).toEqual([]);
	});

	it('should reject an amount above what is left after an earlier refund', () => {
		const earlier = [{ amountCents: 5025, createdAt: '2026-01-05T12:00:00.000Z' }];
		const repository = new InMemoryOrderRepository([{ ...placed, refunds: earlier }]);
		expect(refundOrder(repository, 'o1', { amountCents: 1551 }, now)).toEqual({ ok: false, error: 'not-refundable' });
		expect(repository.get('o1')?.refunds).toEqual(earlier);
	});

	it('should reject a refund of a cancelled order', () => {
		const repository = new InMemoryOrderRepository([{ ...placed, status: 'cancelled' }]);
		expect(refundOrder(repository, 'o1', { amountCents: 100 }, now)).toEqual({ ok: false, error: 'not-refundable' });
	});

	it('should reject an unknown order', () => {
		const repository = new InMemoryOrderRepository([placed]);
		expect(refundOrder(repository, 'o9', { amountCents: 100 }, now)).toEqual({ ok: false, error: 'order-not-found' });
	});

	it('should refund a shipped order', () => {
		const repository = new InMemoryOrderRepository([{ ...placed, status: 'shipped' }]);
		expect(refundOrder(repository, 'o1', { amountCents: 100 }, now).ok).toBe(true);
	});
});

describe('refundOrderHandler (hidden)', () => {
	it('should answer 201 with the updated order', () => {
		const repository = new InMemoryOrderRepository([placed]);
		const response = refundOrderHandler(repository, { id: 'o1' }, { amountCents: 2025 });
		expect(response.status).toBe(201);
		expect(response.body).toEqual({ ...placed, refunds: [{ amountCents: 2025, createdAt: expect.any(String) }] });
		expect(repository.get('o1')?.refunds).toHaveLength(1);
	});

	it('should answer 400 for a body the schema rejects, before looking for the order', () => {
		const repository = new InMemoryOrderRepository([placed]);
		for (const body of [{ amountCents: 0 }, { amountCents: 1.5 }, { amountCents: '5' }, {}, undefined]) {
			expect(refundOrderHandler(repository, { id: 'o1' }, body)).toEqual({
				status: 400,
				body: { error: 'invalid-body' },
			});
		}
		expect(refundOrderHandler(repository, { id: 'o9' }, {})).toEqual({ status: 400, body: { error: 'invalid-body' } });
		expect(repository.get('o1')?.refunds).toEqual([]);
	});

	it('should answer 404 for an unknown order', () => {
		const repository = new InMemoryOrderRepository([placed]);
		expect(refundOrderHandler(repository, { id: 'o9' }, { amountCents: 100 })).toEqual({
			status: 404,
			body: { error: 'order-not-found' },
		});
	});

	it('should answer 409 for a cancelled order', () => {
		const repository = new InMemoryOrderRepository([{ ...placed, status: 'cancelled' }]);
		expect(refundOrderHandler(repository, { id: 'o1' }, { amountCents: 100 })).toEqual({
			status: 409,
			body: { error: 'not-refundable' },
		});
	});

	it('should answer 409 for an amount above the refundable amount', () => {
		const repository = new InMemoryOrderRepository([placed]);
		expect(refundOrderHandler(repository, { id: 'o1' }, { amountCents: 6576 })).toEqual({
			status: 409,
			body: { error: 'not-refundable' },
		});
	});
});
