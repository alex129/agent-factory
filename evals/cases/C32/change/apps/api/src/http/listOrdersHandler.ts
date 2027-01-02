import { formatMoney } from '@fixture/shared/domain/money/formatMoney';
import type { Order } from '@fixture/shared/domain/order/Order';
import { OrderListQuerySchema } from '@fixture/shared/domain/order/OrderListQuery';
import { orderTotalCents } from '@fixture/shared/domain/order/orderTotalCents';
import { listCustomerOrders } from '../application/listCustomerOrders';
import type { OrderRepository } from '../application/OrderRepository';
import type { HttpResponse } from './HttpResponse';

export type OrderSummary = { id: string; status: Order['status']; totalText: string };

export type ListOrdersBody = OrderSummary[] | { error: 'invalid-query' };

export function listOrdersHandler(repository: OrderRepository, query: unknown): HttpResponse<ListOrdersBody> {
	const parsed = OrderListQuerySchema.safeParse(query);
	if (!parsed.success) return { status: 400, body: { error: 'invalid-query' } };
	const { orders } = listCustomerOrders(repository, parsed.data.customerId);
	const summaries = orders.map((order) => ({
		id: order.id,
		status: order.status,
		totalText: formatMoney(orderTotalCents(order), order.currency),
	}));
	return { status: 200, body: summaries };
}
