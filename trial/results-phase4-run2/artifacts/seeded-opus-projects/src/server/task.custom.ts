// Hand-written rules for Task: the hooks the generated router calls and the handlers of its custom actions.
// A thrown HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { eq } from "drizzle-orm";
import { projects } from "../db/project-schema.ts";
import type { Task } from "../db/task-schema.ts";
import type { CreateTask, UpdateTask } from "../shared/task.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext, Tx } from "./hooks.ts";

const ALLOWED: Record<string, readonly string[]> = {
  todo: ["doing"],
  doing: ["done", "todo"],
  done: [],
};

/** The project must exist (400) and be open (409). */
async function requireOpenProject(db: Tx, projectId: string): Promise<void> {
  const [project] = await db
    .select({ id: projects.id, status: projects.status })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!project) {
    throw new HttpError(400, "projectId does not refer to an existing project");
  }
  if (project.status === "closed") {
    throw new HttpError(409, "project is closed: tasks cannot be added to it");
  }
}

/** Every new task starts todo; the project must exist and be open. */
export async function beforeCreate(input: CreateTask, ctx: HookContext): Promise<CreateTask> {
  await requireOpenProject(ctx.db, input.projectId);
  return { ...input, status: "todo" };
}

/** Status moves only todo->doing, doing->done, doing->todo; the same status is fine. */
export async function beforeUpdate(row: Task, change: Change<UpdateTask>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const input = change.input;
  if (input.status !== undefined && input.status !== row.status) {
    const allowed = ALLOWED[row.status] ?? [];
    if (!allowed.includes(input.status)) {
      throw new HttpError(409, `task status cannot change from ${row.status} to ${input.status}`);
    }
  }
  if (input.projectId !== undefined && input.projectId !== row.projectId) {
    await requireOpenProject(ctx.db, input.projectId);
  }
}
