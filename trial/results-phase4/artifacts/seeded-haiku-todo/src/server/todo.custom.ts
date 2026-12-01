// Hand-written rules for Todo: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import type { Todo } from "../db/todo-schema.ts";
import type { CreateTodo, ReplaceTodo } from "../shared/todo.ts";
import type { Change, HookContext } from "./hooks.ts";
import { HttpError } from "./http.ts";

/** The title must not be blank: empty or whitespace-only titles are refused with 400. */
function assertNotBlankTitle(title: unknown): void {
  if (typeof title === "string" && title.trim() === "") {
    throw new HttpError(400, "title must not be blank");
  }
}

/**
 * Runs on POST /todos after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written.
 */
export async function beforeCreate(input: CreateTodo, _ctx: HookContext): Promise<CreateTodo> {
  assertNotBlankTitle(input.title);
  return input;
}

/**
 * Runs on PUT /todos/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written.
 */
export async function beforeUpdate(_row: Todo, _change: Change<ReplaceTodo>, _ctx: HookContext): Promise<void> {
  assertNotBlankTitle((_change as { title?: unknown }).title);
}
