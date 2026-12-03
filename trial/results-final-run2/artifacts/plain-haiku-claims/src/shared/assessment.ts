import { z } from 'zod';

export const recommendations = ['pay', 'decline', 'partial'] as const;

export const AssessmentInput = z.object({
  claimId: z.string().min(1, 'Claim is required'),
  recommendation: z.enum(recommendations),
  amount: z.number().min(0, 'Amount cannot be negative'),
  note: z.string().trim().nullish(),
});
