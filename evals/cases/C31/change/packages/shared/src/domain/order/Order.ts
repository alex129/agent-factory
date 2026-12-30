import { z } from 'zod';

const OrderLineSchema = z.object({
	productId: z.string().min(1),
	quantity: z.number().int().positive(),
	unitPriceCents: z.number().int().nonnegative(),
});

const RefundSchema = z.object({
	amountCents: z.number().int().positive(),
	createdAt: z.string().min(1),
});

export const OrderSchema = z.object({
	id: z.string().min(1),
	customerId: z.string().min(1),
	lines: z.array(OrderLineSchema).min(1),
	status: z.enum(['placed', 'shipped', 'cancelled']),
	createdAt: z.string().min(1),
	refunds: z.array(RefundSchema).default([]),
});

export type Order = z.infer<typeof OrderSchema>;
