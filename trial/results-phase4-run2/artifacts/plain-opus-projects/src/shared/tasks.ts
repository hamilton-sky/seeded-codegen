import { z } from "zod";

export const taskStatuses = ["todo", "doing", "done"] as const;
export type TaskStatus = (typeof taskStatuses)[number];

export const taskStatusSchema = z.enum(taskStatuses, {
  error: "status must be one of todo, doing, done",
});

const titleSchema = z
  .string({ error: "title is required" })
  .trim()
  .min(1, { error: "title is required" });

/** Body of POST /tasks. A valid `status` is accepted but ignored: every task starts todo. */
export const taskCreateSchema = z.object({
  projectId: z
    .string({ error: "projectId is required" })
    .trim()
    .min(1, { error: "projectId is required" }),
  title: titleSchema,
  status: taskStatusSchema.optional(),
});
export type TaskCreate = z.infer<typeof taskCreateSchema>;

/** Body of PATCH /tasks/<id>. */
export const taskUpdateSchema = z.object({
  title: titleSchema.optional(),
  status: taskStatusSchema.optional(),
});
export type TaskUpdate = z.infer<typeof taskUpdateSchema>;

/** The status moves a task may make. Staying on the same status is always allowed. */
export const allowedTransitions: Record<TaskStatus, readonly TaskStatus[]> = {
  todo: ["doing"],
  doing: ["done", "todo"],
  done: [],
};

export function canMove(from: TaskStatus, to: TaskStatus): boolean {
  return from === to || allowedTransitions[from].includes(to);
}

export type Task = {
  id: string;
  projectId: string;
  title: string;
  status: TaskStatus;
};
