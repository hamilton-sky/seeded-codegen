// Hand-written rules for Project: the hooks the generated router calls and the handlers of its custom actions.
// The projects target's rules (targets/projects/requests.md) that the spec cannot express: a status only the server
// sets, closing (only once every task of the project is done) and reopening. Each runs in one transaction (ctx.db).
import { and, eq, ne } from "drizzle-orm";
import { projects, type Project } from "../db/project-schema.ts";
import { tasks } from "../db/task-schema.ts";
import type { CreateProject } from "../shared/project.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/** Runs on POST /projects before the insert. A client `status` is ignored: every new project is open. */
export async function beforeCreate(input: CreateProject, _ctx: HookContext): Promise<CreateProject> {
  return { ...input, status: "open" };
}

/** Sets the project's status and answers the stored row. */
async function setStatus(row: Project, status: string, ctx: HookContext): Promise<Project> {
  const [updated] = await ctx.db.update(projects).set({ status }).where(eq(projects.id, row.id)).returning();
  if (!updated) throw new HttpError(404, "Project not found");
  return updated;
}

/**
 * POST /projects/:id/close: a closed project is 409, and so is one with any task that is not done (read through
 * ctx.db, in the action's transaction). Otherwise the project becomes closed; one with no task closes too.
 */
export async function close(row: Project, _body: unknown, ctx: HookContext): Promise<Project> {
  if (row.status === "closed") throw new HttpError(409, "the project is already closed");
  const [open] = await ctx.db
    .select({ id: tasks.id, status: tasks.status })
    .from(tasks)
    .where(and(eq(tasks.projectId, row.id), ne(tasks.status, "done")))
    .limit(1);
  if (open) throw new HttpError(409, `the project has a task that is ${open.status}; every task must be done before it closes`);
  return setStatus(row, "closed", ctx);
}

/** POST /projects/:id/reopen: a closed project becomes open; an open one is 409. */
export async function reopen(row: Project, _body: unknown, ctx: HookContext): Promise<Project> {
  if (row.status !== "closed") throw new HttpError(409, `the project is ${row.status}; only a closed project can be reopened`);
  return setStatus(row, "open", ctx);
}
