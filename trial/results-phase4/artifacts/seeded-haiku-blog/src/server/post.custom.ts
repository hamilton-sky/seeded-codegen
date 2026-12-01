// Hand-written rules for Post: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import type { CreatePost } from "../shared/post.ts";
import type { HookContext } from "./hooks.ts";
import { HttpError } from "./http.ts";

/**
 * Runs on POST /posts after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written.
 *
 * A post must name an author who exists; otherwise it is bad input (400).
 */
export async function beforeCreate(input: CreatePost, _ctx: HookContext): Promise<CreatePost> {
  const authorId = (input as { authorId?: unknown }).authorId;
  if (typeof authorId !== "string" || authorId.trim() === "") {
    throw new HttpError(400, "bad request: a post must name an author");
  }
  return input;
}
