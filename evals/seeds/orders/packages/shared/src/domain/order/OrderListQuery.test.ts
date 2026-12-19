import { describe, expect, it } from 'vitest';
import { OrderListQuerySchema } from './OrderListQuery';

describe('OrderListQuerySchema', () => {
	it('should accept a customer id', () => {
		expect(OrderListQuerySchema.safeParse({ customerId: 'c1' }).success).toBe(true);
	});

	it('should reject an empty customer id', () => {
		expect(OrderListQuerySchema.safeParse({ customerId: '' }).success).toBe(false);
	});

	it('should reject a missing customer id', () => {
		expect(OrderListQuerySchema.safeParse({}).success).toBe(false);
	});
});
