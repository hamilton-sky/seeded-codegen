import { z } from 'zod';
import { pageQuery } from './locations.ts';

export const commentCreate = z.object({
  workOrderId: z.string().min(1, 'workOrderId is required'),
  body: z.string().trim().min(1, 'body is required').max(2000, 'body must be at most 2000 characters'),
});

export const commentQuery = pageQuery.extend({
  workOrderId: z.string().optional(),
});
