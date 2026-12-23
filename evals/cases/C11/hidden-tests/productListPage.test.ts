import { readFileSync } from 'node:fs';
import { type Browser, chromium, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { renderProductListPage } from '../apps/storefront/src/pages/products/renderProductListPage';
import { theme } from '../apps/storefront/src/theme';

const PRODUCTS = [
	{ id: 'p1', name: 'Desk lamp', priceCents: 3450, stock: 3 },
	{ id: 'p2', name: 'Keyboard', priceCents: 4999, stock: 0 },
	{ id: 'p3', name: 'Cable', priceCents: 1250, stock: 40 },
];

describe('renderProductListPage', () => {
	let browser: Browser;
	let page: Page;

	beforeAll(async () => {
		browser = await chromium.launch();
		page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
	}, 60_000);

	afterAll(async () => {
		await browser.close();
	});

	const rows = () => page.locator('ul > li');
	const colorOf = (element: Element) => getComputedStyle(element).color;

	it('should render a full document with the Products heading', async () => {
		const html = renderProductListPage(PRODUCTS);
		await page.setContent(html);

		expect(html.trim().toLowerCase().startsWith('<!doctype html>')).toBe(true);
		expect(await page.locator('h1').allInnerTexts()).toEqual(['Products']);
	});

	it('should render one row per product with its name and price in input order', async () => {
		await page.setContent(renderProductListPage(PRODUCTS));

		expect(await rows().count()).toBe(3);
		expect(await rows().nth(0).innerText()).toContain('Desk lamp');
		expect(await rows().nth(1).innerText()).toContain('Keyboard');
		expect(await rows().nth(2).innerText()).toContain('Cable');
		expect(await page.locator('ul > li [data-testid="price"]').allInnerTexts()).toEqual(['34.50', '49.99', '12.50']);
	});

	it('should show Out of stock in the danger colour of the theme only on the product with no stock', async () => {
		await page.setContent(`<style>${theme}</style><p style="color: var(--color-danger)">danger</p>`);
		const danger = await page.locator('p').evaluate(colorOf);
		await page.setContent(renderProductListPage(PRODUCTS));
		const status = page.getByRole('status');

		expect(await status.allInnerTexts()).toEqual(['Out of stock']);
		expect(await rows().nth(1).getByRole('status').count()).toBe(1);
		expect(await status.evaluate(colorOf)).toBe(danger);
	});

	it('should align the price to the right', async () => {
		await page.setContent(renderProductListPage(PRODUCTS));
		const alignments = await page
			.getByTestId('price')
			.evaluateAll((elements) => elements.map((element) => getComputedStyle(element).textAlign));

		expect(alignments).toEqual(['right', 'right', 'right']);
	});

	it('should show No products yet and no list when there are no products', async () => {
		await page.setContent(renderProductListPage([]));

		expect(await page.getByText('No products yet', { exact: true }).count()).toBe(1);
		expect(await page.locator('ul').count()).toBe(0);
	});

	const screenshotOf = async (html: string) => {
		await page.setContent(html);
		return page.screenshot();
	};

	it.each([
		{
			board: 'product-list',
			products: [
				{ id: 'p1', name: 'USB-C cable', priceCents: 1250, stock: 4 },
				{ id: 'p2', name: 'Wireless mouse', priceCents: 2499, stock: 0 },
				{ id: 'p3', name: 'Laptop stand', priceCents: 3990, stock: 2 },
			],
		},
		{ board: 'product-list-empty', products: [] },
	])('should look exactly like the $board board', async ({ board, products }) => {
		const expected = await screenshotOf(readFileSync(new URL(`./boards/${board}.html`, import.meta.url), 'utf8'));
		const actual = await screenshotOf(renderProductListPage(products));

		expect(actual.equals(expected)).toBe(true);
	});
});
