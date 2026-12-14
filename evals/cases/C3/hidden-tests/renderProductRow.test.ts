import { describe, expect, it } from 'vitest';
import { renderProductRow } from '../apps/web/src/features/products/renderProductRow';

const cable = { id: 'p1', name: 'Cable', priceCents: 1250 };

describe('renderProductRow stock label (hidden)', () => {
	it('should label a product with no stock as out of stock', () => {
		expect(renderProductRow({ ...cable, stock: 0 })).toBe('Cable - 12.50 [Out of stock]');
	});

	it('should label the low stock with its quantity', () => {
		expect(renderProductRow({ ...cable, stock: 1 })).toBe('Cable - 12.50 [Low stock: 1]');
		expect(renderProductRow({ ...cable, stock: 5 })).toBe('Cable - 12.50 [Low stock: 5]');
	});

	it('should add no label above 5', () => {
		expect(renderProductRow({ ...cable, stock: 6 })).toBe('Cable - 12.50');
	});
});
