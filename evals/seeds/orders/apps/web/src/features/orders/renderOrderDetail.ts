import { formatPrice } from '@fixture/shared/domain/money/formatPrice';
import type { Order } from '@fixture/shared/domain/order/Order';
import { orderTotalCents } from '@fixture/shared/domain/order/orderTotalCents';

const STATUS_LABELS = { placed: 'Placed', shipped: 'Shipped', cancelled: 'Cancelled' };

export function renderOrderDetail(order: Order): string {
	const lines = order.lines.map(
		(line) =>
			`${line.quantity} x ${line.productId} @ ${formatPrice(line.unitPriceCents)} = ${formatPrice(line.quantity * line.unitPriceCents)}`,
	);
	return [
		`Order ${order.id} (${STATUS_LABELS[order.status]})`,
		...lines,
		`Total: ${formatPrice(orderTotalCents(order))}`,
	].join('\n');
}
