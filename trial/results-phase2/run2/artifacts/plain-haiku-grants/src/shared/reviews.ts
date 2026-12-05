import { z } from 'zod';

export const scoreSchema = z
  .number({ error: 'Score must be a whole number from 1 to 10' })
  .int('Score must be a whole number from 1 to 10')
  .min(1, 'Score must be a whole number from 1 to 10')
  .max(10, 'Score must be a whole number from 1 to 10');

export const reviewSchema = z.object({
  proposalId: z.string().min(1, 'Application is required'),
  score: scoreSchema,
  comments: z.string().max(5000, 'Comments can be at most 5000 characters').nullish(),
});

export const reviewPatchSchema = z.object({
  score: scoreSchema.optional(),
  comments: z.string().max(5000, 'Comments can be at most 5000 characters').nullish(),
});
