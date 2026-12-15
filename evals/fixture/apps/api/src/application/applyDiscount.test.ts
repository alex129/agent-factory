import { describe, expect, it } from 'vitest';
import { applyDiscount } from './applyDiscount';

describe('applyDiscount', () => {
	it('should take the percentage off an exact amount', () => {
		expect(applyDiscount(1000, 10)).toBe(900);
	});

	it('should return the price when the discount is zero', () => {
		expect(applyDiscount(1250, 0)).toBe(1250);
	});
});
