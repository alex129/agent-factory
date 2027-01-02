import { describe, expect, it } from 'vitest';
import { renderOrderDetail } from './renderOrderDetail';

const baseOrder = {
	id: 'o1',
	customerId: 'c1',
	lines: [
		{ productId: 'p1', quantity: 2, unitPriceCents: 1275 },
		{ productId: 'p2', quantity: 1, unitPriceCents: 4025 },
	],
	status: 'shipped' as const,
	createdAt: '2026-01-05T10:00:00.000Z',
};

describe('renderOrderDetail with refunds', () => {
	it('should render Partially refunded and the refunded line when refunds are below the total', () => {
		const order = {
			...baseOrder,
			refunds: [
				{ amountCents: 1000, createdAt: '2026-01-06T10:00:00.000Z' },
				{ amountCents: 500, createdAt: '2026-01-07T10:00:00.000Z' },
			],
		};
		const lines = renderOrderDetail(order).split('\n');
		expect(lines[0]).toBe('Order o1 (Partially refunded)');
		expect(lines[lines.length - 2]).toBe('Total: 65.75');
		expect(lines[lines.length - 1]).toBe('Refunded: 15.00');
	});

	it('should render Refunded and the refunded line when refunds equal the total', () => {
		const order = {
			...baseOrder,
			refunds: [
				{ amountCents: 5000, createdAt: '2026-01-06T10:00:00.000Z' },
				{ amountCents: 1575, createdAt: '2026-01-07T10:00:00.000Z' },
			],
		};
		const lines = renderOrderDetail(order).split('\n');
		expect(lines[0]).toBe('Order o1 (Refunded)');
		expect(lines[lines.length - 1]).toBe('Refunded: 65.75');
	});

	it('should render Partially refunded when refunds are one cent below the total', () => {
		const order = {
			...baseOrder,
			refunds: [{ amountCents: 6574, createdAt: '2026-01-06T10:00:00.000Z' }],
		};
		expect(renderOrderDetail(order).split('\n')[0]).toBe('Order o1 (Partially refunded)');
	});

	it('should render exactly as before when the order has no refunds', () => {
		expect(renderOrderDetail({ ...baseOrder, refunds: [] })).toBe(
			['Order o1 (Shipped)', '2 x p1 @ 12.75 = 25.50', '1 x p2 @ 40.25 = 40.25', 'Total: 65.75'].join('\n'),
		);
	});
});
