import type { Order } from '@fixture/shared/domain/order/Order';
import type { RefundRequest } from '@fixture/shared/domain/order/RefundRequest';
import { refundableCents } from '@fixture/shared/domain/order/refundableCents';
import type { OrderRepository } from './OrderRepository';

export type RefundOrderResult = { ok: true; order: Order } | { ok: false; error: 'order-not-found' | 'not-refundable' };

export function refundOrder(
	repository: OrderRepository,
	orderId: string,
	request: RefundRequest,
	now: Date,
): RefundOrderResult {
	const order = repository.get(orderId);
	if (order === undefined) return { ok: false, error: 'order-not-found' };
	if (order.status === 'cancelled' || request.amountCents > refundableCents(order)) {
		return { ok: false, error: 'not-refundable' };
	}
	const refunded = {
		...order,
		refunds: [...order.refunds, { amountCents: request.amountCents, createdAt: now.toISOString() }],
	};
	repository.save(refunded);
	return { ok: true, order: refunded };
}
