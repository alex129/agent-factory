import { describe, expect, it } from 'vitest';
import { renderOrderRow } from './renderOrderRow';

const order = {
	id: 'o1',
	customerId: 'c1',
	lines: [{ productId: 'p1', quantity: 2, unitPriceCents: 1275 }],
	status: 'placed' as const,
	createdAt: '2026-01-05T10:00:00.000Z',
};

describe('renderOrderRow', () => {
	it('should render the id, the status label and the formatted total', () => {
		expect(renderOrderRow(order)).toBe('o1 - Placed - 25.50');
	});

	it('should render the label of a cancelled order', () => {
		expect(renderOrderRow({ ...order, status: 'cancelled' })).toBe('o1 - Cancelled - 25.50');
	});
});
