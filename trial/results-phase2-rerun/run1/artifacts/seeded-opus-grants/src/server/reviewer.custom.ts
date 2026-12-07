// Hand-written rules for Reviewer: a reviewer who has scored anything can't be removed.
import { eq } from "drizzle-orm";
import type { Reviewer } from "../db/reviewer-schema.ts";
import { reviews } from "../db/review-schema.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

export async function beforeDelete(row: Reviewer, ctx: HookContext): Promise<void> {
  const scored = await ctx.db.select({ id: reviews.id }).from(reviews).where(eq(reviews.reviewerId, row.userName)).limit(1);
  if (scored.length > 0) {
    throw new HttpError(409, "A reviewer who has scored an application can't be removed");
  }
}
