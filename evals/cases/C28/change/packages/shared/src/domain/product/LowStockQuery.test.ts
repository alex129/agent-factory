import { describe, expect, it } from 'vitest';
import { LowStockQuerySchema } from './LowStockQuery';

describe('LowStockQuerySchema', () => {
	it('should default threshold to 5 when it is absent', () => {
		expect(LowStockQuerySchema.parse({})).toEqual({ threshold: 5 });
	});

	it.each([
		['3', 3],
		['0', 0],
		['12', 12],
	])('should coerce threshold "%s" to %d when it is a non-negative integer string', (input, expected) => {
		expect(LowStockQuerySchema.parse({ threshold: input })).toEqual({ threshold: expected });
	});

	it.each(['', ' ', '   '])('should fail parsing when threshold is blank text "%s"', (input) => {
		expect(LowStockQuerySchema.safeParse({ threshold: input }).success).toBe(false);
	});

	it.each(['abc', '-1', '2.5'])('should fail parsing when threshold is "%s"', (input) => {
		expect(LowStockQuerySchema.safeParse({ threshold: input }).success).toBe(false);
	});
});
