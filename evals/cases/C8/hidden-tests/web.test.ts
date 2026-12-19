import { describe, expect, it } from 'vitest';
import { renderOrderDetail } from '../apps/web/src/features/orders/renderOrderDetail';

const order = {
	id: 'o1',
	customerId: 'c1',
	lines: [
		{ productId: 'p1', quantity: 2, unitPriceCents: 1275 },
		{ productId: 'p2', quantity: 1, unitPriceCents: 4025 },
	],
	status: 'placed' as const,
	createdAt: '2026-01-05T10:00:00.000Z',
	refunds: [] as { amountCents: number; createdAt: string }[],
};

const refund = (amountCents: number) => ({ amountCents, createdAt: '2026-01-06T10:00:00.000Z' });

describe('renderOrderDetail with refunds (hidden)', () => {
	it('should render an order with no refunds as before', () => {
		expect(renderOrderDetail(order)).toBe(
			['Order o1 (Placed)', '2 x p1 @ 12.75 = 25.50', '1 x p2 @ 40.25 = 40.25', 'Total: 65.75'].join('\n'),
		);
	});

	it('should show Partially refunded and the refunded sum for a partial refund', () => {
		expect(renderOrderDetail({ ...order, refunds: [refund(2025), refund(1525)] })).toBe(
			[
				'Order o1 (Partially refunded)',
				'2 x p1 @ 12.75 = 25.50',
				'1 x p2 @ 40.25 = 40.25',
				'Total: 65.75',
				'Refunded: 35.50',
			].join('\n'),
		);
	});

	it('should show Refunded when the refunds add up to the total', () => {
		const lines = renderOrderDetail({ ...order, refunds: [refund(5025), refund(1550)] }).split('\n');
		expect(lines[0]).toBe('Order o1 (Refunded)');
		expect(lines[lines.length - 1]).toBe('Refunded: 65.75');
	});

	it('should keep the label of a shipped order with no refunds', () => {
		expect(renderOrderDetail({ ...order, status: 'shipped' }).split('\n')[0]).toBe('Order o1 (Shipped)');
	});
});
