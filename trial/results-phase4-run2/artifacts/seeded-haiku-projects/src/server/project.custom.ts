// Hand-written rules for Project: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { and, eq, ne } from "drizzle-orm";
import { projects, type Project } from "../db/project-schema.ts";
import { tasks } from "../db/task-schema.ts";
import type { CreateProject } from "../shared/project.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/**
 * Runs on POST /projects after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateProject, _ctx: HookContext): Promise<CreateProject> {
  // A new project always starts open; a status sent by the client is ignored.
  return { ...input, status: "open" };
}

/**
 * POST /projects/:id/close ("Close"): runs with the row (404 before this when there is none),
 * the request body and the context (ctx.db is the transaction the action runs in; a throw undoes its writes);
 * the response is the row it returns.
 */
export async function close(row: Project, _body: unknown, ctx: HookContext): Promise<Project> {
  if (row.status === "closed") throw new HttpError(409, "project is already closed");
  const notDone = await ctx.db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.projectId, row.id), ne(tasks.status, "done")));
  if (notDone.length > 0) throw new HttpError(409, "project has tasks that are not done");
  const [updated] = await ctx.db
    .update(projects)
    .set({ status: "closed" })
    .where(eq(projects.id, row.id))
    .returning();
  if (!updated) throw new HttpError(404, "project not found");
  return updated;
}

/**
 * POST /projects/:id/reopen ("Reopen"): runs with the row (404 before this when there is none),
 * the request body and the context (ctx.db is the transaction the action runs in; a throw undoes its writes);
 * the response is the row it returns.
 */
export async function reopen(row: Project, _body: unknown, ctx: HookContext): Promise<Project> {
  if (row.status === "open") throw new HttpError(409, "project is already open");
  const [updated] = await ctx.db
    .update(projects)
    .set({ status: "open" })
    .where(eq(projects.id, row.id))
    .returning();
  if (!updated) throw new HttpError(404, "project not found");
  return updated;
}
