import { expect, test } from '@playwright/test';

test('creates an order', async ({ page }) => {
	await expect(page.getByTestId('order-row')).toBeVisible();
});
