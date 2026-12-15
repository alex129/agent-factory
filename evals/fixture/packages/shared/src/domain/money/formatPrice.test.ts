import { describe, expect, it } from 'vitest';
import { formatPrice } from './formatPrice';

describe('formatPrice', () => {
	it('should format whole amounts with two decimals', () => {
		expect(formatPrice(1250)).toBe('12.50');
	});

	it('should format cents of two digits', () => {
		expect(formatPrice(1999)).toBe('19.99');
	});
});
