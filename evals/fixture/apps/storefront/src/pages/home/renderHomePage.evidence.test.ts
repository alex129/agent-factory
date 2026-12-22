import { expect, test } from '@playwright/test';
import { renderHomePage } from './renderHomePage';

test('shows the storefront heading on the home page', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 720 });
	await page.setContent(renderHomePage());

	await expect(page.getByRole('heading', { name: 'Stockroom', exact: true })).toBeInViewport();
	await page.screenshot({ path: 'ui-evidence/EVAL-0/storefront-01-home.png', fullPage: true });
});
