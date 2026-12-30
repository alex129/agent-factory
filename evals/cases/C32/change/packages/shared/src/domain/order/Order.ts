import { z } from 'zod';

const OrderLineSchema = z.object({
	productId: z.string().min(1),
	quantity: z.number().int().positive(),
	unitPriceCents: z.number().int().nonnegative(),
});

export const OrderSchema = z.object({
	id: z.string().min(1),
	customerId: z.string().min(1),
	lines: z.array(OrderLineSchema).min(1),
	status: z.enum(['placed', 'shipped', 'cancelled']),
	createdAt: z.string().min(1),
	currency: z.enum(['EUR', 'USD']).default('EUR'),
});

export type Order = z.infer<typeof OrderSchema>;
