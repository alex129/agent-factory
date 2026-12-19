import { z } from 'zod';

export const OrderListQuerySchema = z.object({
	customerId: z.string().min(1),
});

export type OrderListQuery = z.infer<typeof OrderListQuerySchema>;
