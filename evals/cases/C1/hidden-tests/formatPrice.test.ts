import { describe, expect, it } from 'vitest';
import { formatPrice } from '../packages/shared/src/domain/money/formatPrice';

describe('formatPrice (hidden)', () => {
	it('should pad a single digit of cents', () => {
		expect(formatPrice(1205)).toBe('12.05');
	});

	it('should format less than one unit', () => {
		expect(formatPrice(5)).toBe('0.05');
	});

	it('should format zero', () => {
		expect(formatPrice(0)).toBe('0.00');
	});

	it('should keep the two decimals of exact units', () => {
		expect(formatPrice(100)).toBe('1.00');
		expect(formatPrice(1250)).toBe('12.50');
	});
});
