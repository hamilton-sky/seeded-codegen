// Hand-written rules for Project: the hooks the generated router calls and the handlers of its custom actions.
// A thrown HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { and, eq, ne } from "drizzle-orm";
import { projects, type Project } from "../db/project-schema.ts";
import { tasks } from "../db/task-schema.ts";
import type { CreateProject } from "../shared/project.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/** Every new project starts open; a status sent on create is ignored. */
export async function beforeCreate(input: CreateProject, _ctx: HookContext): Promise<CreateProject> {
  return { ...input, status: "open" };
}

/** POST /projects/:id/close: only an open project whose tasks are all done. */
export async function close(row: Project, _body: unknown, ctx: HookContext): Promise<Project> {
  if (row.status === "closed") {
    throw new HttpError(409, "project is already closed");
  }
  const pending = await ctx.db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.projectId, row.id), ne(tasks.status, "done")))
    .limit(1);
  if (pending.length > 0) {
    throw new HttpError(409, "project has tasks that are not done");
  }
  const [updated] = await ctx.db
    .update(projects)
    .set({ status: "closed" })
    .where(eq(projects.id, row.id))
    .returning();
  if (!updated) throw new HttpError(404, "project not found");
  return updated;
}

/** POST /projects/:id/reopen: only a closed project. */
export async function reopen(row: Project, _body: unknown, ctx: HookContext): Promise<Project> {
  if (row.status !== "closed") {
    throw new HttpError(409, "project is already open");
  }
  const [updated] = await ctx.db
    .update(projects)
    .set({ status: "open" })
    .where(eq(projects.id, row.id))
    .returning();
  if (!updated) throw new HttpError(404, "project not found");
  return updated;
}
