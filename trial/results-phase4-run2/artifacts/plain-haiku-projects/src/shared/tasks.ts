import { z } from "zod";

export const TASK_STATUSES = ["todo", "doing", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export interface Task {
  id: string;
  projectId: string;
  title: string;
  status: TaskStatus;
}

export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === "string" && (TASK_STATUSES as readonly string[]).includes(value);
}

// The only status changes allowed: todo -> doing, doing -> done, doing -> todo.
const NEXT: Record<TaskStatus, readonly TaskStatus[]> = {
  todo: ["doing"],
  doing: ["done", "todo"],
  done: [],
};

// Sending the status a task already has is always fine.
export function canMove(from: TaskStatus, to: TaskStatus): boolean {
  return from === to || NEXT[from].includes(to);
}

// A `status` sent when creating a task is ignored when valid; the server checks it separately.
export const createTaskSchema = z.object({
  projectId: z.string({ error: "Project is required" }).trim().min(1, "Project is required"),
  title: z.string({ error: "Title is required" }).trim().min(1, "Title is required"),
});

export const updateTaskSchema = z.object({
  title: z
    .string({ error: "Title must be text" })
    .trim()
    .min(1, "Title is required")
    .optional(),
  status: z
    .enum(TASK_STATUSES, { error: "Status must be todo, doing or done" })
    .optional(),
});
