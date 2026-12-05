import { z } from 'zod';
import { hasAtMostTwoDecimals } from './money.ts';

export const costCentreCreate = z.object({
  code: z.string().regex(/^[A-Z]{2}-\d{3}$/, 'code must look like CC-104'),
  name: z.string().trim().min(1, 'name is required').max(120, 'name is at most 120 characters'),
  budget: z
    .number()
    .min(0, 'budget cannot be negative')
    .max(1000000, 'budget is at most 1000000')
    .refine(hasAtMostTwoDecimals, 'budget has more than two decimals'),
});

export const costCentreUpdate = costCentreCreate.partial();
