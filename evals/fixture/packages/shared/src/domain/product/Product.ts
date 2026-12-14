import { z } from 'zod';

export const ProductSchema = z.object({
	id: z.string().min(1),
	name: z.string().min(1),
	priceCents: z.number().int().nonnegative(),
	stock: z.number().int().nonnegative(),
});

export type Product = z.infer<typeof ProductSchema>;
