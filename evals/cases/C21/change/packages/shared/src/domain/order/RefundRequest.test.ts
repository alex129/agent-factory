import { describe, expect, it } from 'vitest';
import { RefundRequestSchema } from './RefundRequest';

describe('RefundRequestSchema', () => {
	it.each([1, 500, 1000000])('should accept the positive integer %s', (amountCents) => {
		expect(RefundRequestSchema.safeParse({ amountCents }).success).toBe(true);
	});

	it.each([0, -1, 10.5])('should reject the amount %s', (amountCents) => {
		expect(RefundRequestSchema.safeParse({ amountCents }).success).toBe(false);
	});

	it('should reject a body without amountCents', () => {
		expect(RefundRequestSchema.safeParse({}).success).toBe(false);
	});

	it('should reject an amount given as text', () => {
		expect(RefundRequestSchema.safeParse({ amountCents: '100' }).success).toBe(false);
	});
});
