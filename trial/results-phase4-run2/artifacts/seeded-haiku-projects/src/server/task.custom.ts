// Hand-written rules for Task: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { eq } from "drizzle-orm";
import { projects } from "../db/project-schema.ts";
import type { Task } from "../db/task-schema.ts";
import type { CreateTask, UpdateTask } from "../shared/task.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** The only status moves a task may make; any other change of status is refused. */
const ALLOWED_MOVES = new Set(["todo>doing", "doing>done", "doing>todo"]);

/**
 * Runs on POST /tasks after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateTask, ctx: HookContext): Promise<CreateTask> {
  const [project] = await ctx.db.select().from(projects).where(eq(projects.id, input.projectId));
  if (!project) throw new HttpError(400, "projectId: no such project");
  if (project.status === "closed") throw new HttpError(409, "project is closed; reopen it to add tasks");
  // A new task always starts todo; a status sent by the client is ignored.
  return { ...input, status: "todo" };
}

/**
 * Runs on PATCH /tasks/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: Task, change: Change<UpdateTask>, _ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const next = change.input.status;
  if (next === undefined || next === row.status) return;
  if (!ALLOWED_MOVES.has(`${row.status}>${next}`)) {
    throw new HttpError(409, `status cannot move from ${row.status} to ${next}`);
  }
}
