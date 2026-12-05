import { z } from "zod";
import { titleSchema, isoTime } from "./common.ts";
import { PRIORITIES, STATUSES } from "./constants.ts";

const details = z
  .string({ error: "Details must be text" })
  .max(4000, { error: "Details must be at most 4000 characters" });

export const workOrderInput = z.object({
  locationId: z
    .string({ error: "Location is required" })
    .min(1, { error: "Location is required" }),
  title: titleSchema,
  details: details.nullish(),
  priority: z.enum(PRIORITIES, { error: "Priority must be low, normal or urgent" }).nullish(),
  photo: z.string({ error: "Photo must be an uploaded file" }).min(1).nullish(),
});

export const workOrderPatch = workOrderInput.partial();

// Query parameters of GET /work-orders. Numbers arrive as text and are checked by the router.
export const workOrderQuery = z.object({
  q: z.string().optional(),
  status: z.enum(STATUSES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  locationId: z.string().min(1).optional(),
  assigneeId: z.string().min(1).optional(),
  "dueBy.gte": isoTime.optional(),
  "dueBy.lt": isoTime.optional(),
  limit: z.string().regex(/^\d+$/, { error: "limit must be a whole number" }).optional(),
  offset: z.string().regex(/^\d+$/, { error: "offset must be a whole number" }).optional(),
});
