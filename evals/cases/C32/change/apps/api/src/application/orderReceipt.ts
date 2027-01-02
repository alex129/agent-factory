import { formatMoney } from '@fixture/shared/domain/money/formatMoney';
import type { Order } from '@fixture/shared/domain/order/Order';
import { orderTotalCents } from '@fixture/shared/domain/order/orderTotalCents';

export function orderReceiptText(order: Order): string {
	const lines = order.lines.map(
		(line) =>
			`${line.quantity} x ${line.productId} @ ${formatMoney(line.unitPriceCents, order.currency)} = ${formatMoney(line.quantity * line.unitPriceCents, order.currency)}`,
	);
	return [`Receipt ${order.id}`, ...lines, `Total: ${formatMoney(orderTotalCents(order), order.currency)}`].join('\n');
}
