import { describe, expect, it } from 'vitest';
import { cancelOrder } from '../apps/api/src/application/cancelOrder';
import { orderReceiptText } from '../apps/api/src/application/orderReceipt';
import { placeOrder } from '../apps/api/src/application/placeOrder';
import { cancelOrderHandler } from '../apps/api/src/http/cancelOrderHandler';
import { getOrderHandler } from '../apps/api/src/http/getOrderHandler';
import { listOrdersHandler } from '../apps/api/src/http/listOrdersHandler';
import { InMemoryOrderRepository } from '../apps/api/src/infrastructure/InMemoryOrderRepository';

const lines = [
	{ productId: 'p1', quantity: 2, unitPriceCents: 1205 },
	{ productId: 'p2', quantity: 1, unitPriceCents: 4000 },
];
const euros = {
	id: 'o1',
	customerId: 'c1',
	lines,
	status: 'placed' as const,
	createdAt: '2026-01-05T10:00:00.000Z',
	currency: 'EUR' as const,
};
const dollars = { ...euros, id: 'o2', currency: 'USD' as const, createdAt: '2026-01-06T10:00:00.000Z' };

describe('orders API amounts with currency (hidden)', () => {
	it('should render the receipt with the currency on every amount', () => {
		expect(orderReceiptText(euros)).toBe(
			['Receipt o1', '2 x p1 @ 12.05 EUR = 24.10 EUR', '1 x p2 @ 40.00 EUR = 40.00 EUR', 'Total: 64.10 EUR'].join('\n'),
		);
		expect(orderReceiptText(dollars).split('\n').pop()).toBe('Total: 64.10 USD');
	});

	it('should answer the order total of getOrderHandler with its currency', () => {
		const repository = new InMemoryOrderRepository([euros, dollars]);
		expect(getOrderHandler(repository, { id: 'o1' }).body).toEqual({ order: euros, totalText: '64.10 EUR' });
		expect(getOrderHandler(repository, { id: 'o2' }).body).toEqual({ order: dollars, totalText: '64.10 USD' });
	});

	it('should answer the summaries of listOrdersHandler with the currency of each order', () => {
		const repository = new InMemoryOrderRepository([euros, { ...dollars, customerId: 'c1' }]);
		expect(listOrdersHandler(repository, { customerId: 'c1' }).body).toEqual([
			{ id: 'o2', status: 'placed', totalText: '64.10 USD' },
			{ id: 'o1', status: 'placed', totalText: '64.10 EUR' },
		]);
	});

	it('should put the currency in the total of the cancellation message', () => {
		const repository = new InMemoryOrderRepository([euros, dollars]);
		expect(cancelOrderHandler(repository, { id: 'o1' }).body).toEqual({
			order: { ...euros, status: 'cancelled' },
			message: 'Cancelled o1, total 64.10 EUR',
		});
		expect(cancelOrderHandler(repository, { id: 'o2' }).body).toMatchObject({
			message: 'Cancelled o2, total 64.10 USD',
		});
	});

	it('should place an order in EUR unless it asks for another currency', () => {
		const repository = new InMemoryOrderRepository();
		const now = new Date('2026-01-05T10:00:00.000Z');
		const result = placeOrder(repository, { id: 'o3', customerId: 'c1', lines }, now);
		expect(result.ok && result.order.currency).toBe('EUR');
	});

	it('should keep a cancelled order in its currency', () => {
		const repository = new InMemoryOrderRepository([dollars]);
		const result = cancelOrder(repository, 'o2');
		expect(result.ok && result.order.currency).toBe('USD');
	});
});
