import { formatPrice } from '@fixture/shared/domain/money/formatPrice';
import type { Order } from '@fixture/shared/domain/order/Order';
import { orderTotalCents } from '@fixture/shared/domain/order/orderTotalCents';
import type { OrderRepository } from '../application/OrderRepository';
import type { Caller } from './Caller';
import type { HttpResponse } from './HttpResponse';

export type GetOrderBody = { order: Order; totalText: string } | { error: 'order-not-found' };

export function getOrderHandler(
	repository: OrderRepository,
	caller: Caller,
	params: { id: string },
): HttpResponse<GetOrderBody> {
	const order = repository.get(params.id);
	if (order === undefined || order.customerId !== caller.customerId)
		return { status: 404, body: { error: 'order-not-found' } };
	return { status: 200, body: { order, totalText: formatPrice(orderTotalCents(order)) } };
}
