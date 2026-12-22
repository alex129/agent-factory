import { describe, expect, it } from 'vitest';
import { renderHomePage } from './renderHomePage';

describe('renderHomePage', () => {
	it('should render a full document with the storefront heading', () => {
		const html = renderHomePage();

		expect(html.startsWith('<!doctype html>')).toBe(true);
		expect(html).toContain('<h1>Stockroom</h1>');
	});
});
