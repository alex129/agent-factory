import type { Order } from '@fixture/shared/domain/order/Order';
import { RefundRequestSchema } from '@fixture/shared/domain/order/RefundRequest';
import type { OrderRepository } from '../application/OrderRepository';
import { refundOrder } from '../application/refundOrder';
import type { HttpResponse } from './HttpResponse';

export type RefundOrderBody = { order: Order } | { error: 'invalid-body' | 'order-not-found' | 'not-refundable' };

export function refundOrderHandler(
	repository: OrderRepository,
	params: { id: string },
	body: unknown,
): HttpResponse<RefundOrderBody> {
	const parsed = RefundRequestSchema.safeParse(body);
	if (!parsed.success) return { status: 400, body: { error: 'invalid-body' } };
	const result = refundOrder(repository, params.id, parsed.data, new Date());
	if (!result.ok) return { status: result.error === 'order-not-found' ? 404 : 409, body: { error: result.error } };
	return { status: 201, body: { order: result.order } };
}
