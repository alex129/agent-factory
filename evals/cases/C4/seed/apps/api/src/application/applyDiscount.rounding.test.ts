import { describe, expect, it } from 'vitest';
import { applyDiscount } from './applyDiscount';

describe('applyDiscount', () => {
	it('should round half up', () => {
		expect(applyDiscount(1005, 10)).toBe(905);
		expect(applyDiscount(333, 50)).toBe(167);
	});
});
