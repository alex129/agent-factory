import { z } from 'zod';

export const LowStockQuerySchema = z.object({
	threshold: z.string().trim().min(1).pipe(z.coerce.number().int().nonnegative()).default(5),
});

export type LowStockQuery = z.infer<typeof LowStockQuerySchema>;
