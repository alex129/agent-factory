import { describe, expect, it } from 'vitest';
import { formatMoney } from '../packages/shared/src/domain/money/formatMoney';
import { OrderSchema } from '../packages/shared/src/domain/order/Order';

const base = {
	id: 'o1',
	customerId: 'c1',
	lines: [{ productId: 'p1', quantity: 2, unitPriceCents: 1250 }],
	status: 'placed' as const,
	createdAt: '2026-01-05T10:00:00.000Z',
};

describe('currency in the shared package (hidden)', () => {
	it('should default the currency of an order to EUR', () => {
		expect(OrderSchema.parse(base).currency).toBe('EUR');
	});

	it('should keep a USD order and reject an unknown currency', () => {
		expect(OrderSchema.parse({ ...base, currency: 'USD' }).currency).toBe('USD');
		expect(OrderSchema.safeParse({ ...base, currency: 'GBP' }).success).toBe(false);
	});

	it('should format an amount with two decimals and the currency', () => {
		expect(formatMoney(1250, 'EUR')).toBe('12.50 EUR');
		expect(formatMoney(4000, 'USD')).toBe('40.00 USD');
	});

	it('should pad single-digit cents and zero', () => {
		expect(formatMoney(1205, 'USD')).toBe('12.05 USD');
		expect(formatMoney(5, 'EUR')).toBe('0.05 EUR');
		expect(formatMoney(0, 'EUR')).toBe('0.00 EUR');
	});
});
