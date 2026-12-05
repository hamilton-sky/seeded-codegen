export const PRIORITIES = ['low', 'normal', 'urgent'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const STATUSES = ['reported', 'assigned', 'in-progress', 'on-hold', 'done', 'cancelled'] as const;
export type Status = (typeof STATUSES)[number];

export const MOVES = ['take', 'release', 'start', 'hold', 'resume', 'finish', 'cancel'] as const;
export type Move = (typeof MOVES)[number];

export function isOpen(status: Status): boolean {
  return status !== 'done' && status !== 'cancelled';
}

const HOUR = 60 * 60 * 1000;

// How long after being reported a work order is due, by urgency.
export const DUE_WINDOW_MS: Record<Priority, number> = {
  urgent: 4 * HOUR,
  normal: 72 * HOUR,
  low: 240 * HOUR,
};

export function dueFor(priority: Priority, reportedAt: Date): Date {
  return new Date(reportedAt.getTime() + DUE_WINDOW_MS[priority]);
}

// Shapes the API answers with (times are ISO strings in UTC).
export interface LocationRow {
  id: string;
  name: string;
  floor: number;
  openCount: number;
}

export interface WorkOrderRow {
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

export interface CommentRow {
  id: string;
  workOrderId: string;
  body: string;
  authorId: string;
  createdAt: string;
}

export interface FileRow {
  id: string;
  filename: string;
  mimeType: string;
}

export interface Page<T> {
  items: T[];
  total: number;
}
