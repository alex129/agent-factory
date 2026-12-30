import { formatMoney } from '@fixture/shared/domain/money/formatMoney';
import type { Order } from '@fixture/shared/domain/order/Order';
import { orderTotalCents } from '@fixture/shared/domain/order/orderTotalCents';
import { cancelOrder } from '../application/cancelOrder';
import type { OrderRepository } from '../application/OrderRepository';
import type { HttpResponse } from './HttpResponse';

export type CancelOrderBody = { order: Order; message: string } | { error: 'order-not-found' | 'not-cancellable' };

export function cancelOrderHandler(repository: OrderRepository, params: { id: string }): HttpResponse<CancelOrderBody> {
	const result = cancelOrder(repository, params.id);
	if (!result.ok) return { status: result.error === 'order-not-found' ? 404 : 409, body: { error: result.error } };
	const message = `Cancelled ${result.order.id}, total ${formatMoney(orderTotalCents(result.order), result.order.currency)}`;
	return { status: 200, body: { order: result.order, message } };
}
