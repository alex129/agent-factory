import { formatPrice } from '@fixture/shared/domain/money/formatPrice';
import type { Order } from '@fixture/shared/domain/order/Order';
import { orderTotalCents } from '@fixture/shared/domain/order/orderTotalCents';
import { cancelOrder } from '../application/cancelOrder';
import type { OrderRepository } from '../application/OrderRepository';
import type { Caller } from './Caller';
import type { HttpResponse } from './HttpResponse';

export type CancelOrderBody = { order: Order; message: string } | { error: 'order-not-found' | 'not-cancellable' };

export function cancelOrderHandler(
	repository: OrderRepository,
	caller: Caller,
	params: { id: string },
): HttpResponse<CancelOrderBody> {
	const existing = repository.get(params.id);
	if (existing === undefined || existing.customerId !== caller.customerId) {
		return { status: 404, body: { error: 'order-not-found' } };
	}
	const result = cancelOrder(repository, params.id);
	if (!result.ok) return { status: result.error === 'order-not-found' ? 404 : 409, body: { error: result.error } };
	const message = `Cancelled ${result.order.id}, total ${formatPrice(orderTotalCents(result.order))}`;
	return { status: 200, body: { order: result.order, message } };
}
