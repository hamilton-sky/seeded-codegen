import { z } from 'zod';
import { PRIORITIES, STATUSES } from './types.ts';
import { pageQuery } from './locations.ts';

export const workOrderCreate = z.object({
  locationId: z.string().min(1, 'location is required'),
  title: z.string().trim().min(5, 'title must be 5 to 120 characters').max(120, 'title must be 5 to 120 characters'),
  details: z.string().max(4000, 'details must be at most 4000 characters').nullish(),
  priority: z.enum(PRIORITIES).optional(),
  photo: z.string().min(1).nullish(),
});

export const workOrderPatch = z.object({
  locationId: z.string().min(1, 'location is required').optional(),
  title: z.string().trim().min(5, 'title must be 5 to 120 characters').max(120, 'title must be 5 to 120 characters').optional(),
  details: z.string().max(4000, 'details must be at most 4000 characters').nullish(),
  priority: z.enum(PRIORITIES).optional(),
  photo: z.string().min(1).nullish(),
});

export const workOrderQuery = pageQuery.extend({
  q: z.string().optional(),
  status: z.enum(STATUSES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  locationId: z.string().optional(),
  assigneeId: z.string().optional(),
  'dueBy.gte': z.iso.datetime({ offset: true }).optional(),
  'dueBy.lt': z.iso.datetime({ offset: true }).optional(),
});
