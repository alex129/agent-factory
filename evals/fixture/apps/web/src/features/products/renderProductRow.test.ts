import { describe, expect, it } from 'vitest';
import { renderProductRow } from './renderProductRow';

describe('renderProductRow', () => {
	it('should render the name and the formatted price', () => {
		expect(renderProductRow({ id: 'p1', name: 'Cable', priceCents: 1250, stock: 40 })).toBe('Cable - 12.50');
	});
});
