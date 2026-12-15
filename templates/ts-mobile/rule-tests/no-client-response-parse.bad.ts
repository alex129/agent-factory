import { z } from 'zod';

const OrderResponseSchema = z.object({ id: z.string() });

export const order = OrderResponseSchema.parse({ id: 'order-1' });
