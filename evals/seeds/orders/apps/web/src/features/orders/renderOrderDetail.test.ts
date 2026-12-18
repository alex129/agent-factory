import { describe, expect, it } from 'vitest';
import { renderOrderDetail } from './renderOrderDetail';

const order = {
	id: 'o1',
	customerId: 'c1',
	lines: [
		{ productId: 'p1', quantity: 2, unitPriceCents: 1275 },
		{ productId: 'p2', quantity: 1, unitPriceCents: 4025 },
	],
	status: 'shipped' as const,
	createdAt: '2026-01-05T10:00:00.000Z',
};

describe('renderOrderDetail', () => {
	it('should render the header with the status label', () => {
		expect(renderOrderDetail(order).split('\n')[0]).toBe('Order o1 (Shipped)');
	});

	it('should render each line with its unit price and line total', () => {
		const lines = renderOrderDetail(order).split('\n');
		expect(lines[1]).toBe('2 x p1 @ 12.75 = 25.50');
		expect(lines[2]).toBe('1 x p2 @ 40.25 = 40.25');
	});

	it('should end with the total', () => {
		const lines = renderOrderDetail(order).split('\n');
		expect(lines[lines.length - 1]).toBe('Total: 65.75');
	});
});
