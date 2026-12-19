import type { Order } from '@fixture/shared/domain/order/Order';

export interface OrderRepository {
	list(): Order[];
	get(id: string): Order | undefined;
	save(order: Order): void;
}
