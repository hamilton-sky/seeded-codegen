import { z } from "zod";

export const priorities = ["low", "normal", "urgent"] as const;
export const statuses = ["reported", "assigned", "in-progress", "on-hold", "done", "cancelled"] as const;
export const moves = ["take", "release", "start", "hold", "resume", "finish", "cancel"] as const;

export type Priority = (typeof priorities)[number];
export type Status = (typeof statuses)[number];
export type Move = (typeof moves)[number];

/** How long after being reported a work order is due, in hours. */
export const dueHours: Record<Priority, number> = { urgent: 4, normal: 72, low: 240 };

const title = z.string().min(5, "Title needs at least 5 characters").max(120, "Title is at most 120 characters");
const details = z.string().max(4000, "Details are at most 4000 characters");

export const workOrderCreate = z.object({
  locationId: z.string().min(1, "Location is required"),
  title,
  details: details.nullish(),
  priority: z.enum(priorities).nullish(),
  photo: z.string().min(1).nullish(),
});

export const workOrderPatch = z.object({
  locationId: z.string().min(1, "Location is required").optional(),
  title: title.optional(),
  details: details.nullish(),
  priority: z.enum(priorities).optional(),
  photo: z.string().min(1).nullish(),
});

export const workOrderQuery = z.object({
  q: z.string().optional(),
  status: z.enum(statuses).optional(),
  priority: z.enum(priorities).optional(),
  locationId: z.string().optional(),
  assigneeId: z.string().optional(),
  "dueBy.gte": z.iso.datetime({ offset: true }).optional(),
  "dueBy.lt": z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

export type WorkOrderCreate = z.infer<typeof workOrderCreate>;
export type WorkOrderPatch = z.infer<typeof workOrderPatch>;
