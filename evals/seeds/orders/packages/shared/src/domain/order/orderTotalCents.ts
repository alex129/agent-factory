import type { Order } from './Order';

export function orderTotalCents(order: Order): number {
	return order.lines.reduce((total, line) => total + line.quantity * line.unitPriceCents, 0);
}
