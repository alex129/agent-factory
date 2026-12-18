import type { Order } from '@fixture/shared/domain/order/Order';
import type { OrderRepository } from './OrderRepository';

export type CancelOrderResult =
	| { ok: true; order: Order }
	| { ok: false; error: 'order-not-found' | 'not-cancellable' };

export function cancelOrder(repository: OrderRepository, orderId: string): CancelOrderResult {
	const order = repository.get(orderId);
	if (order === undefined) return { ok: false, error: 'order-not-found' };
	if (order.status !== 'placed') return { ok: false, error: 'not-cancellable' };
	const cancelled = { ...order, status: 'cancelled' as const };
	repository.save(cancelled);
	return { ok: true, order: cancelled };
}
