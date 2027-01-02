import { formatMoney } from '@fixture/shared/domain/money/formatMoney';
import type { Order } from '@fixture/shared/domain/order/Order';
import { orderTotalCents } from '@fixture/shared/domain/order/orderTotalCents';
import type { OrderRepository } from '../application/OrderRepository';
import type { HttpResponse } from './HttpResponse';

export type GetOrderBody = { order: Order; totalText: string } | { error: 'order-not-found' };

export function getOrderHandler(repository: OrderRepository, params: { id: string }): HttpResponse<GetOrderBody> {
	const order = repository.get(params.id);
	if (order === undefined) return { status: 404, body: { error: 'order-not-found' } };
	return { status: 200, body: { order, totalText: formatMoney(orderTotalCents(order), order.currency) } };
}
