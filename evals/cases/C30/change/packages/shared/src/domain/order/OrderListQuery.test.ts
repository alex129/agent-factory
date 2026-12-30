import { describe, expect, it } from 'vitest';
import { OrderListQuerySchema } from './OrderListQuery';

describe('OrderListQuerySchema', () => {
	it('should accept an empty query', () => {
		expect(OrderListQuerySchema.safeParse({}).success).toBe(true);
	});

	it('should reject a query that is not an object', () => {
		expect(OrderListQuerySchema.safeParse(null).success).toBe(false);
	});
});
