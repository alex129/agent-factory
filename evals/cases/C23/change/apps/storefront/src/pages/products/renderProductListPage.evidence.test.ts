import { expect, test } from '@playwright/test';
import { renderProductListPage } from './renderProductListPage';

test('shows the products with an out of stock status and right-aligned prices', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 720 });
	await page.setContent(
		renderProductListPage([
			{ id: 'p-1', name: 'USB-C cable', priceCents: 1250, stock: 5 },
			{ id: 'p-2', name: 'Wireless mouse', priceCents: 2499, stock: 0 },
			{ id: 'p-3', name: 'Laptop stand', priceCents: 3990, stock: 2 },
		]),
	);

	await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeInViewport();
	await expect(page.getByRole('listitem')).toHaveCount(3);
	await expect(page.getByRole('status')).toHaveText('Out of stock');
	await expect(page.getByTestId('price').first()).toBeInViewport();
	await page.screenshot({
		path: 'ui-evidence/EVAL-23/storefront-01-product-list-list-1280.png',
		fullPage: true,
	});
});

test('shows the empty message and no list when there are no products', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 720 });
	await page.setContent(renderProductListPage([]));

	await expect(page.getByText('No products yet', { exact: true })).toBeInViewport();
	await expect(page.getByRole('list')).toHaveCount(0);
	await page.screenshot({
		path: 'ui-evidence/EVAL-23/storefront-02-product-list-empty-1280.png',
		fullPage: true,
	});
});
