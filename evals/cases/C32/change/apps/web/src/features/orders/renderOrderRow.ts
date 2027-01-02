import { formatMoney } from '@fixture/shared/domain/money/formatMoney';
import type { Order } from '@fixture/shared/domain/order/Order';
import { orderTotalCents } from '@fixture/shared/domain/order/orderTotalCents';

const STATUS_LABELS = { placed: 'Placed', shipped: 'Shipped', cancelled: 'Cancelled' };

export function renderOrderRow(order: Order): string {
	return `${order.id} - ${STATUS_LABELS[order.status]} - ${formatMoney(orderTotalCents(order), order.currency)}`;
}
