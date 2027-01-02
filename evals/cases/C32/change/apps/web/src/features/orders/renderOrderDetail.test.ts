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
	currency: 'EUR' as const,
	createdAt: '2026-01-05T10:00:00.000Z',
};

describe('renderOrderDetail', () => {
	it('should render the header with the status label', () => {
		expect(renderOrderDetail(order).split('\n')[0]).toBe('Order o1 (Shipped)');
	});

	it('should render each line with its unit price and line total with the currency', () => {
		const lines = renderOrderDetail(order).split('\n');
		expect(lines[1]).toBe('2 x p1 @ 12.75 EUR = 25.50 EUR');
		expect(lines[2]).toBe('1 x p2 @ 40.25 EUR = 40.25 EUR');
	});

	it('should end with the total with the currency', () => {
		const lines = renderOrderDetail(order).split('\n');
		expect(lines[lines.length - 1]).toBe('Total: 65.75 EUR');
	});

	it('should render USD on every amount when the order is in dollars', () => {
		const lines = renderOrderDetail({ ...order, currency: 'USD' }).split('\n');
		expect(lines[1]).toBe('2 x p1 @ 12.75 USD = 25.50 USD');
		expect(lines[3]).toBe('Total: 65.75 USD');
	});
});
