import { describe, expect, it } from 'vitest';
import { InMemoryOrderRepository } from '../infrastructure/InMemoryOrderRepository';
import { refundOrderHandler } from './refundOrderHandler';

const lines = [{ productId: 'p1', quantity: 2, unitPriceCents: 1250 }];
const placed = {
	id: 'o1',
	customerId: 'c1',
	lines,
	status: 'placed' as const,
	createdAt: '2026-01-05T10:00:00.000Z',
	refunds: [] as { amountCents: number; createdAt: string }[],
};

describe('refundOrderHandler', () => {
	it('should answer 201 with the updated order when the refund is valid', () => {
		const repository = new InMemoryOrderRepository([placed]);
		const response = refundOrderHandler(repository, { id: 'o1' }, { amountCents: 1000 });
		expect(response.status).toBe(201);
		expect(response.body).toEqual({
			order: { ...placed, refunds: [{ amountCents: 1000, createdAt: expect.any(String) }] },
		});
		expect(repository.get('o1')?.refunds).toHaveLength(1);
	});

	it.each([
		['a missing amount', {}],
		['a zero amount', { amountCents: 0 }],
		['a negative amount', { amountCents: -5 }],
		['a fractional amount', { amountCents: 10.5 }],
		['a string amount', { amountCents: '100' }],
		['no body', undefined],
	])('should answer 400 invalid-body for %s', (_name, body) => {
		const repository = new InMemoryOrderRepository([placed]);
		expect(refundOrderHandler(repository, { id: 'o1' }, body)).toEqual({
			status: 400,
			body: { error: 'invalid-body' },
		});
		expect(repository.get('o1')?.refunds).toEqual([]);
	});

	it('should check the body before the order when both are wrong', () => {
		const repository = new InMemoryOrderRepository([placed]);
		expect(refundOrderHandler(repository, { id: 'o9' }, {})).toEqual({ status: 400, body: { error: 'invalid-body' } });
	});

	it('should answer 404 for an unknown order', () => {
		const repository = new InMemoryOrderRepository([placed]);
		expect(refundOrderHandler(repository, { id: 'o9' }, { amountCents: 100 })).toEqual({
			status: 404,
			body: { error: 'order-not-found' },
		});
	});

	it('should answer 409 for an amount above the refundable amount', () => {
		const repository = new InMemoryOrderRepository([placed]);
		expect(refundOrderHandler(repository, { id: 'o1' }, { amountCents: 2501 })).toEqual({
			status: 409,
			body: { error: 'not-refundable' },
		});
	});

	it('should answer 409 for a cancelled order', () => {
		const repository = new InMemoryOrderRepository([{ ...placed, status: 'cancelled' }]);
		expect(refundOrderHandler(repository, { id: 'o1' }, { amountCents: 100 })).toEqual({
			status: 409,
			body: { error: 'not-refundable' },
		});
	});
});
