import type { Order } from './Order';
import { orderTotalCents } from './orderTotalCents';

export function refundableCents(order: Order): number {
	const refunded = order.refunds.reduce((sum, refund) => sum + refund.amountCents, 0);
	return orderTotalCents(order) - refunded;
}
