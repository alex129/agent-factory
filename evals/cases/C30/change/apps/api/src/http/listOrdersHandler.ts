import { formatPrice } from '@fixture/shared/domain/money/formatPrice';
import type { Order } from '@fixture/shared/domain/order/Order';
import { OrderListQuerySchema } from '@fixture/shared/domain/order/OrderListQuery';
import { orderTotalCents } from '@fixture/shared/domain/order/orderTotalCents';
import { listCustomerOrders } from '../application/listCustomerOrders';
import type { OrderRepository } from '../application/OrderRepository';
import type { Caller } from './Caller';
import type { HttpResponse } from './HttpResponse';

export type OrderSummary = { id: string; status: Order['status']; totalText: string };

export type ListOrdersBody = OrderSummary[] | { error: 'invalid-query' };

export function listOrdersHandler(
	repository: OrderRepository,
	query: unknown,
	caller: Caller,
): HttpResponse<ListOrdersBody> {
	const parsed = OrderListQuerySchema.safeParse(query);
	if (!parsed.success) return { status: 400, body: { error: 'invalid-query' } };
	const { orders } = listCustomerOrders(repository, caller.customerId);
	const summaries = orders.map((order) => ({
		id: order.id,
		status: order.status,
		totalText: formatPrice(orderTotalCents(order)),
	}));
	return { status: 200, body: summaries };
}
