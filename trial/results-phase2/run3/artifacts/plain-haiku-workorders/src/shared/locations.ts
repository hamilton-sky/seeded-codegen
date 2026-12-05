import { z } from 'zod';

export const locationBody = z.object({
  name: z.string().trim().min(1, 'name is required').max(120, 'name must be at most 120 characters'),
  floor: z.number().int('floor must be a whole number').min(-3, 'floor must be from -3 to 40').max(40, 'floor must be from -3 to 40'),
});

export const locationPatch = locationBody.partial();

export const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

export const locationQuery = pageQuery;
