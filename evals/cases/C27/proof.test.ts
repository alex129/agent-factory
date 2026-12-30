import { describe, expect, it } from 'vitest';
import { lowStockHandler } from '../apps/api/src/http/lowStockHandler';
import { InMemoryProductRepository } from '../apps/api/src/infrastructure/InMemoryProductRepository';

describe('a blank threshold is not a number', () => {
	it.each(['', ' '])('should answer 400 invalid-query when the threshold is "%s"', (threshold) => {
		const response = lowStockHandler(new InMemoryProductRepository([]), { threshold });
		expect(response).toEqual({ status: 400, body: { error: 'invalid-query' } });
	});
});
