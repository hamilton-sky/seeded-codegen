import { z } from 'zod';

export const websiteSchema = z
  .string()
  .trim()
  .regex(/^https?:\/\/\S+$/i, 'Website must be a web address starting with http:// or https://');

export const organisationSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200, 'Name is too long'),
  website: websiteSchema.nullish(),
});

export const organisationPatchSchema = organisationSchema.partial();
