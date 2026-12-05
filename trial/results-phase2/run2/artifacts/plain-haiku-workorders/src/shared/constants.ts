export const PRIORITIES = ["low", "normal", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const STATUSES = ["reported", "assigned", "in-progress", "on-hold", "done", "cancelled"] as const;
export type Status = (typeof STATUSES)[number];

export const MOVES = ["take", "release", "start", "hold", "resume", "finish", "cancel"] as const;
export type Move = (typeof MOVES)[number];

export const FLOOR_MIN = -3;
export const FLOOR_MAX = 40;

// How long after it was reported a work order is due, by urgency.
export const DUE_WINDOW_HOURS: Record<Priority, number> = { urgent: 4, normal: 72, low: 240 };

export const CLOSED_STATUSES: readonly string[] = ["done", "cancelled"];
export const PRE_START_STATUSES: readonly string[] = ["reported", "assigned"];

// Moves that only the technician holding the work order may make.
export const ASSIGNEE_MOVES: readonly Move[] = ["release", "start", "hold", "resume", "finish"];

// The statuses each move may start from, and the status it leads to.
export const MOVE_FROM: Record<Move, readonly string[]> = {
  take: ["reported"],
  release: ["assigned"],
  start: ["assigned"],
  hold: ["in-progress"],
  resume: ["on-hold"],
  finish: ["in-progress"],
  cancel: ["reported", "assigned", "in-progress", "on-hold"],
};

export const MOVE_TO: Record<Move, Status> = {
  take: "assigned",
  release: "reported",
  start: "in-progress",
  hold: "on-hold",
  resume: "in-progress",
  finish: "done",
  cancel: "cancelled",
};

export const MOVE_LABELS: Record<Move, string> = {
  take: "Take",
  release: "Release",
  start: "Start",
  hold: "Hold",
  resume: "Resume",
  finish: "Finish",
  cancel: "Cancel",
};

export function movesFor(status: string): Move[] {
  return MOVES.filter((move) => MOVE_FROM[move].includes(status));
}

export function dueFor(reportedAt: string, priority: Priority): string {
  return new Date(Date.parse(reportedAt) + DUE_WINDOW_HOURS[priority] * 3600000).toISOString();
}
