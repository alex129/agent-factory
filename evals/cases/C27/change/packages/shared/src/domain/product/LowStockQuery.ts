import { z } from 'zod';

export const LowStockQuerySchema = z.object({
	threshold: z.coerce.number().int().nonnegative().default(5),
});

export type LowStockQuery = z.infer<typeof LowStockQuerySchema>;
