import type { Order } from '@fixture/shared/domain/order/Order';
import type { OrderRepository } from './OrderRepository';

export type ListCustomerOrdersResult = { ok: true; orders: Order[] };

export function listCustomerOrders(repository: OrderRepository, customerId: string): ListCustomerOrdersResult {
	const orders = repository
		.list()
		.filter((order) => order.customerId === customerId)
		.sort((first, second) => second.createdAt.localeCompare(first.createdAt));
	return { ok: true, orders };
}
