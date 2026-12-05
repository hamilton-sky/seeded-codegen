import { z } from "zod";

export const PRIORITIES = ["low", "normal", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const STATUSES = ["reported", "assigned", "in-progress", "on-hold", "done", "cancelled"] as const;
export type Status = (typeof STATUSES)[number];

export const MOVES = ["take", "release", "start", "hold", "resume", "finish", "cancel"] as const;
export type Move = (typeof MOVES)[number];

/** Which moves the state of a work order allows (who may make them is checked by the server). */
export const MOVES_BY_STATUS: Record<Status, Move[]> = {
  reported: ["take", "cancel"],
  assigned: ["release", "start", "cancel"],
  "in-progress": ["hold", "finish", "cancel"],
  "on-hold": ["resume", "cancel"],
  done: [],
  cancelled: [],
};

export const OPEN_STATUSES: Status[] = ["reported", "assigned", "in-progress", "on-hold"];

/** Statuses in which title, details, location and photo may still change. */
export const EDITABLE_STATUSES: Status[] = ["reported", "assigned"];

const HOUR = 60 * 60 * 1000;
export const DUE_OFFSET_MS: Record<Priority, number> = {
  urgent: 4 * HOUR,
  normal: 3 * 24 * HOUR,
  low: 10 * 24 * HOUR,
};

export function dueFrom(createdAt: Date, priority: Priority): Date {
  return new Date(createdAt.getTime() + DUE_OFFSET_MS[priority]);
}

export function formatNumber(seq: number): string {
  return `WO-${String(seq).padStart(5, "0")}`;
}

export const woTitle = z
  .string({ error: "Title is required" })
  .min(5, "Title must be at least 5 characters")
  .max(120, "Title must be at most 120 characters")
  .refine((s) => s.trim().length > 0, "Title is required");

export const woDetails = z.string({ error: "Details must be text" }).max(4000, "Details must be at most 4000 characters");

export const woPriority = z.enum(PRIORITIES, { error: "Priority must be one of low, normal, urgent" });

export const woLocationId = z.string({ error: "Location is required" }).min(1, "Location is required");

export const woPhoto = z.string({ error: "Photo must be an uploaded file id" }).min(1, "Photo must be an uploaded file id");

export const workOrderCreateSchema = z.object({
  locationId: woLocationId,
  title: woTitle,
  details: woDetails.nullish(),
  priority: woPriority.default("normal"),
  photo: woPhoto.nullish(),
});

export const workOrderUpdateSchema = z.object({
  locationId: woLocationId.optional(),
  title: woTitle.optional(),
  details: woDetails.nullish(),
  priority: woPriority.optional(),
  photo: woPhoto.nullish(),
});

export type WorkOrderCreate = z.infer<typeof workOrderCreateSchema>;
export type WorkOrderUpdate = z.infer<typeof workOrderUpdateSchema>;

export type WorkOrder = {
  id: string;
  number: string;
  locationId: string;
  title: string;
  details: string | null;
  priority: Priority;
  photo: string | null;
  status: Status;
  reportedBy: string;
  assigneeId: string | null;
  createdAt: string;
  dueBy: string;
  closedAt: string | null;
  commentCount: number;
};

export type Page<T> = { items: T[]; total: number };
