import { z } from 'zod';

export const causes = ['accident', 'theft', 'weather', 'other'] as const;
export const claimStatuses = [
  'draft',
  'submitted',
  'in-review',
  'approved',
  'denied',
  'paid',
  'withdrawn',
  'lapsed',
] as const;
export const claimMoves = ['submit', 'withdraw', 'review', 'approve', 'deny', 'appeal', 'pay', 'lapse'] as const;

export type ClaimStatus = (typeof claimStatuses)[number];

export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be a date as YYYY-MM-DD')
  .refine((s) => !Number.isNaN(Date.parse(s)), 'Must be a real date');

// The server sets status, claimantId and the totals: they are never read from a body.
export const ClaimInput = z.object({
  policyId: z.string().min(1, 'Policy is required'),
  summary: z.string().trim().min(1, 'Summary is required'),
  cause: z.enum(causes),
  incidentDate: isoDate,
  fileBy: isoDate.nullish(),
});

// The policy a claim is against is fixed once it is opened.
export const ClaimPatch = ClaimInput.omit({ policyId: true }).partial();
