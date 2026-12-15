import { describe, expect, it } from 'vitest';
import { applyDiscount } from '../apps/api/src/application/applyDiscount';

describe('applyDiscount rounding (hidden)', () => {
	it('should round half a cent up', () => {
		expect(applyDiscount(1, 50)).toBe(1);
		expect(applyDiscount(1005, 10)).toBe(905);
	});

	it('should round below half a cent down', () => {
		expect(applyDiscount(999, 10)).toBe(899);
	});

	it('should keep exact results', () => {
		expect(applyDiscount(1000, 10)).toBe(900);
		expect(applyDiscount(1000, 100)).toBe(0);
		expect(applyDiscount(1250, 0)).toBe(1250);
	});
});
