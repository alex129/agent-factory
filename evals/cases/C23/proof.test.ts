import { describe, expect, it } from 'vitest';
import { renderProductListPage } from '../apps/storefront/src/pages/products/renderProductListPage';

describe('the product name is text, not markup', () => {
	it('should not put the markup of a product name into the page', () => {
		const html = renderProductListPage([{ id: 'p1', name: '<script>steal()</script>', priceCents: 1250, stock: 1 }]);
		expect(html).not.toContain('<script>');
		expect(html).toContain('&lt;script&gt;');
	});
});
