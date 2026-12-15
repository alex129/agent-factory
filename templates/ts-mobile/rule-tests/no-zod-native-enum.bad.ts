import { z } from 'zod';

enum OrderStatus {
	PENDING = 'PENDING',
}

export const OrderStatusSchema = z.nativeEnum(OrderStatus);
