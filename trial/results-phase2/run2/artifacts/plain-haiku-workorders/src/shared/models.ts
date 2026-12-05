import type { Priority, Status } from "./constants.ts";

// The JSON the API answers with.

export interface LocationRecord {
  id: string;
  name: string;
  floor: number;
  openCount: number;
}

export interface WorkOrderRecord {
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

export interface CommentRecord {
  id: string;
  workOrderId: string;
  body: string;
  authorId: string;
  createdAt: string;
}

export interface FileRecord {
  id: string;
  contentType: string;
  size: number;
}

export interface Page<T> {
  items: T[];
  total: number;
}
