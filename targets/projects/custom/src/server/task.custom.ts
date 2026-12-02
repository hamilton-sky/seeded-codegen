// Hand-written rules for Task: the hooks the generated router calls.
// The projects target's rules (targets/projects/requests.md) that the spec cannot express: a status only the server
// sets on create, no task on a closed project, and the allowed moves between the statuses. That a status is one of
// todo, doing and done is the spec's (`values`): the body is checked before any hook.
import { eq } from "drizzle-orm";
import { projects } from "../db/project-schema.ts";
import type { Task } from "../db/task-schema.ts";
import type { CreateTask, UpdateTask } from "../shared/task.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** The moves a task's status may make; sending the status it already has is always accepted. */
const MOVES: Record<string, readonly string[]> = { todo: ["doing"], doing: ["done", "todo"], done: [] };

/** The project `projectId` names must exist (else 400) and be open (else 409): a closed project takes no task. */
async function openProject(projectId: string, ctx: HookContext): Promise<void> {
  const [project] = await ctx.db.select({ status: projects.status }).from(projects).where(eq(projects.id, projectId));
  if (!project) throw new HttpError(400, "projectId does not match an existing row in projects");
  if (project.status === "closed") throw new HttpError(409, "the project is closed; reopen it to add tasks");
}

/** Runs on POST /tasks before the insert: the project must be open. A client `status` is ignored: every task starts todo. */
export async function beforeCreate(input: CreateTask, ctx: HookContext): Promise<CreateTask> {
  await openProject(input.projectId, ctx);
  return { ...input, status: "todo" };
}

/**
 * Runs on PATCH /tasks/:id before anything is written. A status other than the current one must be an allowed move
 * (else 409, and nothing changes, the title included). A task moved to another project must land in an open one.
 */
export async function beforeUpdate(row: Task, change: Change<UpdateTask>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const { status, projectId } = change.input;
  if (status !== undefined && status !== row.status && !(MOVES[row.status] ?? []).includes(status)) {
    throw new HttpError(409, `a task cannot move from ${row.status} to ${status}`);
  }
  if (projectId !== undefined && projectId !== row.projectId) await openProject(projectId, ctx);
}
