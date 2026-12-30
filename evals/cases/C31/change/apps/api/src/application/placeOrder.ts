import { type Order, OrderSchema } from '@fixture/shared/domain/order/Order';
import type { OrderRepository } from './OrderRepository';

export type PlaceOrderInput = Pick<Order, 'id' | 'customerId' | 'lines'>;

export type PlaceOrderResult = { ok: true; order: Order } | { ok: false; error: 'invalid-order' | 'duplicate-order' };

export function placeOrder(repository: OrderRepository, input: PlaceOrderInput, now: Date): PlaceOrderResult {
	const parsed = OrderSchema.safeParse({ ...input, status: 'placed', createdAt: now.toISOString(), refunds: [] });
	if (!parsed.success) return { ok: false, error: 'invalid-order' };
	if (repository.get(parsed.data.id) !== undefined) return { ok: false, error: 'duplicate-order' };
	repository.save(parsed.data);
	return { ok: true, order: parsed.data };
}
