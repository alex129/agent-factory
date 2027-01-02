import { describe, expect, it } from 'vitest';
import { renderOrderRow } from './renderOrderRow';

const order = {
	id: 'o1',
	customerId: 'c1',
	lines: [{ productId: 'p1', quantity: 2, unitPriceCents: 1275 }],
	status: 'placed' as const,
	currency: 'EUR' as const,
	createdAt: '2026-01-05T10:00:00.000Z',
};

describe('renderOrderRow', () => {
	it('should render the id, the status label and the total with its currency', () => {
		expect(renderOrderRow(order)).toBe('o1 - Placed - 25.50 EUR');
	});

	it('should render the label of a cancelled order', () => {
		expect(renderOrderRow({ ...order, status: 'cancelled' })).toBe('o1 - Cancelled - 25.50 EUR');
	});

	it('should render USD when the order is in dollars', () => {
		expect(renderOrderRow({ ...order, currency: 'USD' })).toBe('o1 - Placed - 25.50 USD');
	});
});
