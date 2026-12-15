import { z } from 'zod';

export const OrderSchema = z.object({ createdAt: z.iso.datetime() });
