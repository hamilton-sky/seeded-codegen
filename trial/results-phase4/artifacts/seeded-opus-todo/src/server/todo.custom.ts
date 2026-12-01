// Hand-written rules for Todo: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import type { Todo } from "../db/todo-schema.ts";
import type { CreateTodo, ReplaceTodo } from "../shared/todo.ts";
import type { Change, HookContext } from "./hooks.ts";
import { HttpError } from "./http.ts";

/** Rule: a todo's title is required and can't be blank (empty or only whitespace). */
function assertTitleNotBlank(title: unknown): void {
  if (typeof title !== "string" || title.trim().length === 0) {
    throw new HttpError(400, "title must not be blank");
  }
}

/** Finds the title the change sets, whatever the shape of Change (input/values/patch or flat). */
function titleOfChange(change: unknown): { present: boolean; value: unknown } {
  if (change === null || typeof change !== "object") return { present: false, value: undefined };
  const c = change as Record<string, unknown>;
  for (const key of ["input", "values", "patch", "body", "data", "next"]) {
    const inner = c[key];
    if (inner !== null && typeof inner === "object" && "title" in (inner as Record<string, unknown>)) {
      return { present: true, value: (inner as Record<string, unknown>).title };
    }
  }
  if ("title" in c) return { present: true, value: c.title };
  return { present: false, value: undefined };
}

/**
 * Runs on POST /todos after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written.
 */
export async function beforeCreate(input: CreateTodo, _ctx: HookContext): Promise<CreateTodo> {
  assertTitleNotBlank((input as { title?: unknown }).title);
  return input;
}

/**
 * Runs on PUT /todos/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written.
 */
export async function beforeUpdate(_row: Todo, change: Change<ReplaceTodo>, _ctx: HookContext): Promise<void> {
  const title = titleOfChange(change);
  // Replace requires the title; the zod schema already refuses a missing one, so check its value here.
  if (title.present) assertTitleNotBlank(title.value);
}
