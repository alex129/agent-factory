import type { Order } from '@fixture/shared/domain/order/Order';
import type { OrderRepository } from '../application/OrderRepository';

export class InMemoryOrderRepository implements OrderRepository {
	private readonly orders = new Map<string, Order>();

	constructor(initial: Order[] = []) {
		for (const order of initial) this.orders.set(order.id, order);
	}

	list(): Order[] {
		return [...this.orders.values()];
	}

	get(id: string): Order | undefined {
		return this.orders.get(id);
	}

	save(order: Order): void {
		this.orders.set(order.id, order);
	}
}
