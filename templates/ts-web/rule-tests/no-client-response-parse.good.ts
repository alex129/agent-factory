import { z } from 'zod';

const OrderRequestSchema = z.object({ id: z.string() });

export const request = OrderRequestSchema.parse({ id: 'order-1' });
