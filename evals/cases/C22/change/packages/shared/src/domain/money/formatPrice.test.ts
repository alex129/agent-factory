import { describe, expect, it } from 'vitest';
import { formatPrice } from './formatPrice';

describe('formatPrice', () => {
	it('should format whole amounts with two decimals', () => {
		expect(formatPrice(1250)).toBe('12.50');
	});

	it('should format cents of two digits', () => {
		expect(formatPrice(1999)).toBe('19.99');
	});

	it('should pad cents to two digits when cents are below ten and units exist', () => {
		expect(formatPrice(1205)).toBe('12.05');
	});

	it('should format zero units with padded cents when the amount is below one unit', () => {
		expect(formatPrice(5)).toBe('0.05');
	});
});
