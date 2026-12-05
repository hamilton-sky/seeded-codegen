import { z } from 'zod';

export const reviewerSchema = z.object({
  userName: z.string().trim().min(1, 'User name is required').max(100, 'User name is too long'),
  fullName: z.string().trim().min(1, 'Full name is required').max(200, 'Full name is too long'),
  organisationId: z.string().min(1, 'Organisation is required'),
});

export const reviewerPatchSchema = reviewerSchema.partial();
