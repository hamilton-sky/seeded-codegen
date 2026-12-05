import { z } from 'zod';

export const PROPOSAL_STATUSES = ['draft', 'submitted', 'in-review', 'funded', 'declined', 'withdrawn'] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

export const MOVES = ['submit', 'review', 'fund', 'decline', 'withdraw'] as const;
export type Move = (typeof MOVES)[number];

export const FUNDING_MIN_AVERAGE = 7;
export const REQUIRED_SCORES = 3;

// True when the euro amount is a whole number of cents.
export function isWholeCents(value: number): boolean {
  const cents = value * 100;
  return Math.abs(cents - Math.round(cents)) < 1e-6;
}

export const amountSchema = z
  .number({ error: 'Amount must be a number' })
  .min(1000, 'Amount must be at least 1000 euros')
  .max(250000, 'Amount must be at most 250000 euros')
  .refine(isWholeCents, 'Amount must be a whole number of cents');

export const proposalSchema = z.object({
  organisationId: z.string().min(1, 'Organisation is required'),
  title: z
    .string({ error: 'Title is required' })
    .min(5, 'Title must be 5 to 150 characters')
    .max(150, 'Title must be 5 to 150 characters'),
  summary: z
    .string({ error: 'Summary is required' })
    .min(200, 'Summary must be 200 to 20000 characters')
    .max(20000, 'Summary must be 200 to 20000 characters'),
  amountRequested: amountSchema,
});

export const proposalPatchSchema = proposalSchema.partial();
