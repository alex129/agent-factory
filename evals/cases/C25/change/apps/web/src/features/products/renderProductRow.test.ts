import { describe, expect, it } from 'vitest';
import { renderProductRow } from './renderProductRow';

describe('renderProductRow', () => {
	it('should render the name and the formatted price', () => {
		expect(renderProductRow({ id: 'p1', name: 'Cable', priceCents: 1250, stock: 40 })).toBe('Cable - 12.50');
	});

	it('should append the out of stock label when the stock is 0', () => {
		expect(renderProductRow({ id: 'p1', name: 'Cable', priceCents: 1250, stock: 0 })).toBe(
			'Cable - 12.50 [Out of stock]',
		);
	});

	it.each([1, 4, 5])('should append the low stock label with the stock when the stock is %i', (stock) => {
		expect(renderProductRow({ id: 'p1', name: 'Cable', priceCents: 1250, stock })).toBe(
			`Cable - 12.50 [Low stock: ${stock}]`,
		);
	});

	it('should render no label when the stock is 6', () => {
		expect(renderProductRow({ id: 'p1', name: 'Cable', priceCents: 1250, stock: 6 })).toBe('Cable - 12.50');
	});
});
