import { z } from "zod";

export const PRIORITIES = ["low", "normal", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const STATUSES = ["reported", "assigned", "in-progress", "on-hold", "done", "cancelled"] as const;
export type Status = (typeof STATUSES)[number];

export const MOVES = ["take", "release", "start", "hold", "resume", "finish", "cancel"] as const;
export type Move = (typeof MOVES)[number];

/** Which moves a work order in each status may make (cancel's permission is checked separately). */
export const MOVES_FROM: Record<Status, Move[]> = {
  reported: ["take", "cancel"],
  assigned: ["release", "start", "cancel"],
  "in-progress": ["hold", "finish", "cancel"],
  "on-hold": ["resume", "cancel"],
  done: [],
  cancelled: [],
};

export const MOVE_TARGET: Record<Move, Status> = {
  take: "assigned",
  release: "reported",
  start: "in-progress",
  hold: "on-hold",
  resume: "in-progress",
  finish: "done",
  cancel: "cancelled",
};

export const DUE_MS: Record<Priority, number> = {
  urgent: 4 * 60 * 60 * 1000,
  normal: 3 * 24 * 60 * 60 * 1000,
  low: 10 * 24 * 60 * 60 * 1000,
};

export const OPEN_STATUSES: Status[] = ["reported", "assigned", "in-progress", "on-hold"];
/** Statuses in which the title, details, location and photo may still change. */
export const EDITABLE_STATUSES: Status[] = ["reported", "assigned"];

const title = z
  .string({ error: "Title is required" })
  .trim()
  .min(5, { error: "Title must be at least 5 characters" })
  .max(120, { error: "Title must be at most 120 characters" });

const details = z
  .string({ error: "Details must be text" })
  .max(4000, { error: "Details must be at most 4000 characters" })
  .nullable()
  .optional();

const priority = z.enum(PRIORITIES, { error: "Priority must be one of low, normal, urgent" });

const locationId = z.string({ error: "Location is required" }).min(1, { error: "Location is required" });

const photo = z.string({ error: "Photo must be an upload id" }).nullable().optional();

export const workOrderCreateSchema = z.object({
  locationId,
  title,
  details,
  priority: priority.optional(),
  photo,
});

export const workOrderUpdateSchema = z.object({
  locationId: locationId.optional(),
  title: title.optional(),
  details,
  priority: priority.optional(),
  photo,
});

export type WorkOrderCreate = z.infer<typeof workOrderCreateSchema>;
export type WorkOrderUpdate = z.infer<typeof workOrderUpdateSchema>;

export interface WorkOrder {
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
}

export function formatNumber(seq: number): string {
  return `WO-${String(seq).padStart(5, "0")}`;
}
