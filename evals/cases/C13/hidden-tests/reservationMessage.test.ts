import { describe, expect, it } from 'vitest';
import { reservationMessage } from '../apps/api/src/application/reservationMessage';
import { reserveStock } from '../apps/api/src/application/reserveStock';
import { InMemoryProductRepository } from '../apps/api/src/infrastructure/InMemoryProductRepository';

const cable = { id: 'p1', name: 'Cable', priceCents: 1250, stock: 4 };

describe('reservationMessage (hidden)', () => {
	it('should name the reserved quantity and the product of a reservation', () => {
		const repository = new InMemoryProductRepository([cable]);
		expect(reservationMessage(reserveStock(repository, 'p1', 3))).toBe('Reserved 3 x Cable');
	});

	it('should name the error of a failed reservation', () => {
		const repository = new InMemoryProductRepository([cable]);
		expect(reservationMessage(reserveStock(repository, 'p9', 1))).toBe('Reservation failed: not-found');
		expect(reservationMessage(reserveStock(repository, 'p1', 0))).toBe('Reservation failed: invalid-quantity');
	});
});
