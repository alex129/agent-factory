import { formatPrice } from '@fixture/shared/domain/money/formatPrice';
import type { Product } from '@fixture/shared/domain/product/Product';
import { describe, expect, it } from 'vitest';
import { renderProductListPage } from './renderProductListPage';

const cable: Product = { id: 'p-1', name: 'USB-C cable', priceCents: 1250, stock: 5 };
const mouse: Product = { id: 'p-2', name: 'Wireless mouse', priceCents: 2499, stock: 0 };
const stand: Product = { id: 'p-3', name: 'Laptop stand', priceCents: 3990, stock: 2 };

function rowsOf(html: string): string[] {
	return html.match(/<li[\s\S]*?<\/li>/g) ?? [];
}

describe('renderProductListPage', () => {
	it('should render a full document with the products heading when given products', () => {
		const html = renderProductListPage([cable]);

		expect(html.startsWith('<!doctype html>')).toBe(true);
		expect(html).toContain('<h1>Products</h1>');
	});

	it('should render a full document with the products heading when the list is empty', () => {
		const html = renderProductListPage([]);

		expect(html.startsWith('<!doctype html>')).toBe(true);
		expect(html).toContain('<h1>Products</h1>');
	});

	it('should render one list row per product in input order when given products', () => {
		const html = renderProductListPage([cable, mouse, stand]);
		const rows = rowsOf(html);

		expect(html).toContain('<ul');
		expect(rows).toHaveLength(3);
		expect(rows[0]).toContain('USB-C cable');
		expect(rows[1]).toContain('Wireless mouse');
		expect(rows[2]).toContain('Laptop stand');
	});

	it('should render each price with formatPrice text in a price element when given products', () => {
		const rows = rowsOf(renderProductListPage([cable, stand]));

		expect(rows[0]).toMatch(new RegExp(`data-testid="price"[^>]*>\\s*${formatPrice(1250)}\\s*<`));
		expect(rows[1]).toMatch(new RegExp(`data-testid="price"[^>]*>\\s*${formatPrice(3990)}\\s*<`));
	});

	it('should right-align the price when given products', () => {
		const html = renderProductListPage([cable]);

		expect(html).toMatch(/\.price\s*\{[^}]*text-align: right/);
	});

	it('should show an out of stock status only on the row with stock 0', () => {
		const rows = rowsOf(renderProductListPage([cable, mouse, stand]));

		expect(rows[0]).not.toContain('role="status"');
		expect(rows[1]).toMatch(/role="status"[^>]*>\s*Out of stock\s*</);
		expect(rows[2]).not.toContain('role="status"');
		expect(rows[0]).not.toContain('Out of stock');
		expect(rows[2]).not.toContain('Out of stock');
	});

	it('should show the empty message and no list when the list is empty', () => {
		const html = renderProductListPage([]);

		expect(html).toContain('No products yet');
		expect(html).not.toContain('<ul');
		expect(html).not.toContain('<li');
	});

	it('should not show the empty message when given products', () => {
		expect(renderProductListPage([cable])).not.toContain('No products yet');
	});

	it('should take its styles from theme tokens without literal colours when rendering', () => {
		const html = renderProductListPage([cable, mouse]);
		const style = html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';
		const withoutRoot = style.replace(/:root\s*\{[^}]*\}/, '');

		expect(withoutRoot).toContain('var(--color-');
		expect(withoutRoot).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
		expect(withoutRoot).not.toMatch(/\b\d+px\b/);
	});
});
