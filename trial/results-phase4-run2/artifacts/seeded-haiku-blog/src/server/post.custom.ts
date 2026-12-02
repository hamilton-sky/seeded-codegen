// Hand-written rules for Post: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { eq } from "drizzle-orm";
import { authors } from "../db/author-schema.ts";
import type { Post } from "../db/post-schema.ts";
import type { CreatePost, UpdatePost } from "../shared/post.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** A post must name an author who exists: otherwise it is bad input (400). Reads through the request's transaction. */
async function requireExistingAuthor(authorId: string, ctx: HookContext): Promise<void> {
  const rows = await ctx.db
    .select({ id: authors.id })
    .from(authors)
    .where(eq(authors.id, authorId));
  if (rows.length === 0) {
    throw new HttpError(400, "authorId must name an existing author");
  }
}

/**
 * Runs on POST /posts after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreatePost, ctx: HookContext): Promise<CreatePost> {
  await requireExistingAuthor(input.authorId, ctx);
  return input;
}

/**
 * Runs on PATCH /posts/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(_row: Post, change: Change<UpdatePost>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") {
    return;
  }
  if (change.input.authorId !== undefined) {
    await requireExistingAuthor(change.input.authorId, ctx);
  }
}
