import { z } from 'zod';

export const RefundRequestSchema = z.object({
	amountCents: z.number().int().positive(),
});

export type RefundRequest = z.infer<typeof RefundRequestSchema>;
