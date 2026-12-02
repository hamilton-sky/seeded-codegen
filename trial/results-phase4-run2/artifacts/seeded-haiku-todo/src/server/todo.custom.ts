// Hand-written rules for Todo: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import type { Todo } from "../db/todo-schema.ts";
import type { CreateTodo, ReplaceTodo } from "../shared/todo.ts";
import type { Change, HookContext } from "./hooks.ts";

/**
 * Runs on POST /todos after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 *
 * Rule: a new todo is not completed unless the request says so. The title is already checked by the spec
 * (required, not blank), so only the default is set here, explicitly.
 */
export async function beforeCreate(input: CreateTodo, _ctx: HookContext): Promise<CreateTodo> {
  return { ...input, completed: input.completed ?? false };
}

/**
 * Runs on PUT /todos/:id after the body validated, before anything is written, with the current row and the
 * change. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the write share.
 *
 * Rule: a replace must give both title and completed. The spec's replace schema already requires both, so
 * nothing more is checked here.
 */
export async function beforeUpdate(_row: Todo, _change: Change<ReplaceTodo>, _ctx: HookContext): Promise<void> {
}
