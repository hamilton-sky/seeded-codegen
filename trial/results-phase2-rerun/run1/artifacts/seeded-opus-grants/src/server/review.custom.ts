// Hand-written rules for Review: who may score, once each, never their own organisation, and the
// application's averageScore kept up to date.
import { and, eq, ne } from "drizzle-orm";
import { proposals } from "../db/proposal-schema.ts";
import type { Review } from "../db/review-schema.ts";
import { reviews } from "../db/review-schema.ts";
import { reviewers } from "../db/reviewer-schema.ts";
import type { CreateReview } from "../shared/review.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/** Works out the application's average score (two decimals, null with no reviews), leaving out `skipId`. */
async function settleAverage(proposalId: string, ctx: HookContext, skipId?: string): Promise<void> {
  const where = skipId ? and(eq(reviews.proposalId, proposalId), ne(reviews.id, skipId)) : eq(reviews.proposalId, proposalId);
  const rows = await ctx.db.select({ score: reviews.score }).from(reviews).where(where);
  const average = rows.length === 0 ? null : Math.round((rows.reduce((s, r) => s + r.score, 0) / rows.length) * 100) / 100;
  await ctx.db.update(proposals).set({ averageScore: average }).where(eq(proposals.id, proposalId));
}

/** The scorer must be on the chair's list, not from the application's organisation, and score it once. */
async function checkScorer(row: Review, ctx: HookContext): Promise<void> {
  const [reviewer] = await ctx.db.select().from(reviewers).where(eq(reviewers.userName, row.reviewerId));
  if (!reviewer) {
    throw new HttpError(403, "Only reviewers on the chair's list may score applications");
  }
  const [proposal] = await ctx.db.select().from(proposals).where(eq(proposals.id, row.proposalId));
  if (!proposal) {
    throw new HttpError(400, "Choose an application that exists");
  }
  if (proposal.organisationId === reviewer.organisationId) {
    throw new HttpError(403, "You can't score an application from your own organisation");
  }
  if (proposal.status !== "in-review") {
    throw new HttpError(409, "Applications can only be scored while they are under review");
  }
  const mine = await ctx.db
    .select({ id: reviews.id })
    .from(reviews)
    .where(and(eq(reviews.proposalId, row.proposalId), eq(reviews.reviewerId, row.reviewerId)));
  if (mine.length > 1) {
    throw new HttpError(409, "You have already scored this application");
  }
  const all = await ctx.db.select({ id: reviews.id }).from(reviews).where(eq(reviews.proposalId, row.proposalId));
  if (all.length > 3) {
    throw new HttpError(409, "This application already has its three scores");
  }
}

/** Who is scoring is only known once the row holds reviewerId: the checks run in afterCreate. */
export async function beforeCreate(input: CreateReview, _ctx: HookContext): Promise<CreateReview> {
  return input;
}

export async function afterCreate(row: Review, ctx: HookContext): Promise<void> {
  await checkScorer(row, ctx);
  await settleAverage(row.proposalId, ctx);
}

export async function afterUpdate(row: Review, before: Review, ctx: HookContext): Promise<void> {
  if (row.proposalId !== before.proposalId) {
    await checkScorer(row, ctx);
    await settleAverage(before.proposalId, ctx);
  }
  await settleAverage(row.proposalId, ctx);
}

export async function beforeDelete(row: Review, ctx: HookContext): Promise<void> {
  await settleAverage(row.proposalId, ctx, row.id);
}
