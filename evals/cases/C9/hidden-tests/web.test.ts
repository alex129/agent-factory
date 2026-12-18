import { describe, expect, it } from 'vitest';
import { renderOrderDetail } from '../apps/web/src/features/orders/renderOrderDetail';
import { renderOrderRow } from '../apps/web/src/features/orders/renderOrderRow';
import { renderProductRow } from '../apps/web/src/features/products/renderProductRow';

const order = {
	id: 'o1',
	customerId: 'c1',
	lines: [
		{ productId: 'p1', quantity: 2, unitPriceCents: 1205 },
		{ productId: 'p2', quantity: 1, unitPriceCents: 4000 },
	],
	status: 'shipped' as const,
	createdAt: '2026-01-05T10:00:00.000Z',
	currency: 'EUR' as const,
};

describe('orders views with currency (hidden)', () => {
	it('should render the order row total with the currency', () => {
		expect(renderOrderRow(order)).toBe('o1 - Shipped - 64.10 EUR');
		expect(renderOrderRow({ ...order, currency: 'USD' })).toBe('o1 - Shipped - 64.10 USD');
	});

	it('should render every amount of the order detail with the currency', () => {
		expect(renderOrderDetail(order)).toBe(
			[
				'Order o1 (Shipped)',
				'2 x p1 @ 12.05 EUR = 24.10 EUR',
				'1 x p2 @ 40.00 EUR = 40.00 EUR',
				'Total: 64.10 EUR',
			].join('\n'),
		);
		expect(
			renderOrderDetail({ ...order, currency: 'USD' })
				.split('\n')
				.pop(),
		).toBe('Total: 64.10 USD');
	});

	it('should keep the product prices on formatPrice', () => {
		expect(renderProductRow({ id: 'p1', name: 'Cable', priceCents: 1250, stock: 4 })).toBe('Cable - 12.50');
	});
});
