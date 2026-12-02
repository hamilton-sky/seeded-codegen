// Hand-written rules for Todo: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import type { Todo } from "../db/todo-schema.ts";
import type { CreateTodo, ReplaceTodo } from "../shared/todo.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** The request's rule: a title is required and can't be blank. The shared zod schema checks it too. */
function checkTitle(title: string | undefined): void {
  if (title === undefined || title.trim() === "") {
    throw new HttpError(400, "title must not be blank");
  }
}

/**
 * Runs on POST /todos after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateTodo, _ctx: HookContext): Promise<CreateTodo> {
  checkTitle(input.title);
  return { ...input, completed: input.completed ?? false };
}

/**
 * Runs on PUT /todos/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(_row: Todo, change: Change<ReplaceTodo>, _ctx: HookContext): Promise<void> {
  if (change.op === "replace" || change.op === "update") {
    if (change.op === "replace" || change.input.title !== undefined) {
      checkTitle(change.input.title);
    }
  }
}
