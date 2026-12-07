// Hand-written rules for Reviewer: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { eq } from "drizzle-orm";
import { reviews } from "../db/review-schema.ts";
import type { Reviewer } from "../db/reviewer-schema.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/**
 * Runs on DELETE /reviewers/:id. A reviewer who has scored anything can't be removed. A score's reviewerId is the
 * reviewer's user name.
 */
export async function beforeDelete(row: Reviewer, ctx: HookContext): Promise<void> {
  const [scored] = await ctx.db.select({ id: reviews.id }).from(reviews).where(eq(reviews.reviewerId, row.userName)).limit(1);
  if (scored) {
    throw new HttpError(409, "A reviewer who has scored an application can't be removed");
  }
}
