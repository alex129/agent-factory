import { describe, expect, it } from 'vitest';
import { ProductSchema } from './Product';

describe('ProductSchema', () => {
	it('should accept a valid product', () => {
		const result = ProductSchema.safeParse({ id: 'p1', name: 'Cable', priceCents: 1250, stock: 4 });
		expect(result.success).toBe(true);
	});

	it('should reject a negative stock', () => {
		const result = ProductSchema.safeParse({ id: 'p1', name: 'Cable', priceCents: 1250, stock: -1 });
		expect(result.success).toBe(false);
	});
});
