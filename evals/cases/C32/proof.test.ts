import { describe, expect, it } from 'vitest';
import { formatMoney } from '../packages/shared/src/domain/money/formatMoney';

describe('money has exactly two decimals', () => {
	it.each([
		[1205, '12.05 EUR'],
		[5, '0.05 EUR'],
		[100, '1.00 EUR'],
	])('should format %i cents as %s', (cents, expected) => {
		expect(formatMoney(cents, 'EUR')).toBe(expected);
	});
});
