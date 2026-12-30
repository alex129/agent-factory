import { z } from 'zod';

export const OrderListQuerySchema = z.object({});

export type OrderListQuery = z.infer<typeof OrderListQuerySchema>;
