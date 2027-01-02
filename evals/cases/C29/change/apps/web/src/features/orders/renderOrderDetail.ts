import { formatPrice } from '@fixture/shared/domain/money/formatPrice';
import type { Order } from '@fixture/shared/domain/order/Order';
import { orderTotalCents } from '@fixture/shared/domain/order/orderTotalCents';
import { refundableCents } from '@fixture/shared/domain/order/refundableCents';

const STATUS_LABELS = { placed: 'Placed', shipped: 'Shipped', cancelled: 'Cancelled' };

export function renderOrderDetail(order: Order): string {
	const lines = order.lines.map(
		(line) =>
			`${line.quantity} x ${line.productId} @ ${formatPrice(line.unitPriceCents)} = ${formatPrice(line.quantity * line.unitPriceCents)}`,
	);
	const total = orderTotalCents(order);
	const hasRefunds = (order.refunds ?? []).length > 0;
	const refundedCents = hasRefunds ? total - refundableCents(order) : 0;
	let label: string = STATUS_LABELS[order.status];
	if (hasRefunds) {
		label = refundableCents(order) > 0 ? 'Partially refunded' : 'Refunded';
	}
	return [
		`Order ${order.id} (${label})`,
		...lines,
		`Total: ${formatPrice(total)}`,
		...(hasRefunds ? [`Refunded: ${formatPrice(refundedCents)}`] : []),
	].join('\n');
}
