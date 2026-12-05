import { z } from "zod";

export const PRIORITIES = ["low", "normal", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const STATUSES = ["reported", "assigned", "in-progress", "on-hold", "done", "cancelled"] as const;
export type Status = (typeof STATUSES)[number];

export const MOVES = ["take", "release", "start", "hold", "resume", "finish", "cancel"] as const;
export type Move = (typeof MOVES)[number];

/** The moves a work order in each status may make. */
export const TRANSITIONS: Record<Status, readonly Move[]> = {
  reported: ["take", "cancel"],
  assigned: ["start", "release", "cancel"],
  "in-progress": ["hold", "finish", "cancel"],
  "on-hold": ["resume", "cancel"],
  done: [],
  cancelled: [],
};

/** The status each move leads to. */
export const MOVE_TARGET: Record<Move, Status> = {
  take: "assigned",
  release: "reported",
  start: "in-progress",
  hold: "on-hold",
  resume: "in-progress",
  finish: "done",
  cancel: "cancelled",
};

const HOUR = 3_600_000;
export const DUE_HOURS: Record<Priority, number> = { urgent: 4, normal: 72, low: 240 };

export function dueFrom(reportedAt: Date, priority: Priority): Date {
  return new Date(reportedAt.getTime() + DUE_HOURS[priority] * HOUR);
}

export function formatNumber(seq: number): string {
  return `WO-${String(seq).padStart(5, "0")}`;
}

export function isClosed(status: string): boolean {
  return status === "done" || status === "cancelled";
}

const titleMessage = "Title must be 5 to 120 characters";

const fields = {
  locationId: z.string({ error: "Location is required" }).min(1, "Location is required"),
  title: z.string({ error: titleMessage }).trim().min(5, titleMessage).max(120, titleMessage),
  details: z
    .string({ error: "Details must be text" })
    .max(4000, "Details must be at most 4000 characters")
    .nullable()
    .optional(),
  priority: z.enum(PRIORITIES, { error: "Priority must be low, normal or urgent" }).optional(),
  photo: z
    .string({ error: "Photo must be the id of an upload" })
    .min(1, "Photo must be the id of an upload")
    .nullable()
    .optional(),
};

export const workOrderCreateSchema = z.object(fields, { error: "The body must be a JSON object" });

export const workOrderUpdateSchema = z.object(
  { ...fields, locationId: fields.locationId.optional(), title: fields.title.optional() },
  { error: "The body must be a JSON object" },
);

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

export type WorkOrderPage = { items: WorkOrder[]; total: number };
