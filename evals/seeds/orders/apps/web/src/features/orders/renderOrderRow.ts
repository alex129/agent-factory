import { formatPrice } from '@fixture/shared/domain/money/formatPrice';
import type { Order } from '@fixture/shared/domain/order/Order';
import { orderTotalCents } from '@fixture/shared/domain/order/orderTotalCents';

const STATUS_LABELS = { placed: 'Placed', shipped: 'Shipped', cancelled: 'Cancelled' };

export function renderOrderRow(order: Order): string {
	return `${order.id} - ${STATUS_LABELS[order.status]} - ${formatPrice(orderTotalCents(order))}`;
}
