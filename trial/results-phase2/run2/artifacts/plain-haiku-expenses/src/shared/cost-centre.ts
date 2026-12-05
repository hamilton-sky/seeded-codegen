import { z } from 'zod';
import { hasAtMostTwoDecimals } from './money.ts';

export const COST_CENTRE_CODE = /^[A-Z]{2}-\d{3}$/;

const costCentreFields = {
  code: z.string().regex(COST_CENTRE_CODE, 'Code must look like CC-104'),
  name: z.string().min(1, 'Name is required'),
  budget: z
    .number({ error: 'Budget must be a number' })
    .min(0, 'Budget cannot be negative')
    .max(1000000, 'Budget cannot be more than 1000000 euros')
    .refine(hasAtMostTwoDecimals, 'Budget can have at most two decimals'),
};

export const costCentreInput = z.object(costCentreFields);
export const costCentrePatch = z.object(costCentreFields).partial();

export type CostCentreInput = z.infer<typeof costCentreInput>;
