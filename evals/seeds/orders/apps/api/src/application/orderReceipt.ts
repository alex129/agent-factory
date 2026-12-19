import { formatPrice } from '@fixture/shared/domain/money/formatPrice';
import type { Order } from '@fixture/shared/domain/order/Order';
import { orderTotalCents } from '@fixture/shared/domain/order/orderTotalCents';

export function orderReceiptText(order: Order): string {
	const lines = order.lines.map(
		(line) =>
			`${line.quantity} x ${line.productId} @ ${formatPrice(line.unitPriceCents)} = ${formatPrice(line.quantity * line.unitPriceCents)}`,
	);
	return [`Receipt ${order.id}`, ...lines, `Total: ${formatPrice(orderTotalCents(order))}`].join('\n');
}
