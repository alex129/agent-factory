import { describe, expect, it } from 'vitest';
import { orderReceiptText } from './orderReceipt';

const order = {
	id: 'o1',
	customerId: 'c1',
	lines: [
		{ productId: 'p1', quantity: 2, unitPriceCents: 1275 },
		{ productId: 'p2', quantity: 1, unitPriceCents: 4025 },
	],
	status: 'placed' as const,
	currency: 'EUR' as const,
	createdAt: '2026-01-05T10:00:00.000Z',
};

describe('orderReceiptText', () => {
	it('should list each line with its unit price and line total with the currency', () => {
		const lines = orderReceiptText(order).split('\n');
		expect(lines[1]).toBe('2 x p1 @ 12.75 EUR = 25.50 EUR');
		expect(lines[2]).toBe('1 x p2 @ 40.25 EUR = 40.25 EUR');
	});

	it('should start with the order id and end with the total with the currency', () => {
		const lines = orderReceiptText(order).split('\n');
		expect(lines[0]).toBe('Receipt o1');
		expect(lines[lines.length - 1]).toBe('Total: 65.75 EUR');
	});

	it('should show USD when the order currency is USD', () => {
		const lines = orderReceiptText({ ...order, currency: 'USD' }).split('\n');
		expect(lines[1]).toBe('2 x p1 @ 12.75 USD = 25.50 USD');
		expect(lines[lines.length - 1]).toBe('Total: 65.75 USD');
	});
});
