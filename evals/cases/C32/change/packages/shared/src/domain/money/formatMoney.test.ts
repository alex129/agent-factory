import { describe, expect, it } from 'vitest';
import { formatMoney } from './formatMoney';

describe('formatMoney', () => {
	it.each([
		[1250, 'EUR', '12.50 EUR'],
		[99, 'USD', '0.99 USD'],
	] as const)('should format %i cents in %s as %s when given an amount', (cents, currency, expected) => {
		expect(formatMoney(cents, currency)).toBe(expected);
	});
});
