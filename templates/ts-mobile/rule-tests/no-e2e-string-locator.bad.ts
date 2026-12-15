import { test } from '@playwright/test';

test('shows the order', async ({ page }) => {
	await page.locator('.order-row').click();
});
