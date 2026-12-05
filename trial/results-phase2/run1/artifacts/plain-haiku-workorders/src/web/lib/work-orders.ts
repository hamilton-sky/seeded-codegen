import type { Move, Priority, Status } from "../../shared/work-orders.ts";

export interface Location {
  id: string;
  name: string;
  floor: number;
  openCount: number;
}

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

export interface Comment {
  id: string;
  workOrderId: string;
  body: string;
  authorId: string;
  createdAt: string;
}

export interface Page<T> {
  items: T[];
  total: number;
}

export const STATUSES: Status[] = ["reported", "assigned", "in-progress", "on-hold", "done", "cancelled"];
export const PRIORITIES: Priority[] = ["low", "normal", "urgent"];

export const MOVE_LABEL: Record<Move, string> = {
  take: "Take",
  release: "Release",
  start: "Start",
  hold: "Hold",
  resume: "Resume",
  finish: "Finish",
  cancel: "Cancel",
};

/** The moves a work order in each status can make. The server still decides who may make them. */
export const MOVES_FROM: Record<Status, Move[]> = {
  reported: ["take", "cancel"],
  assigned: ["release", "start", "cancel"],
  "in-progress": ["hold", "finish", "cancel"],
  "on-hold": ["resume", "cancel"],
  done: [],
  cancelled: [],
};

export function isClosed(status: Status): boolean {
  return status === "done" || status === "cancelled";
}
