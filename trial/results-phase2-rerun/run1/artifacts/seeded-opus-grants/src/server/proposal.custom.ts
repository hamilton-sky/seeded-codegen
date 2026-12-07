// Hand-written rules for Proposal: the hooks the generated router calls and the handlers of its custom actions.
// hookSets: averageScore (kept up to date by the Review hooks in src/server/review.custom.ts).
import { eq } from "drizzle-orm";
import type { Proposal } from "../db/proposal-schema.ts";
import { reviews } from "../db/review-schema.ts";
import type { CreateProposal, UpdateProposal } from "../shared/proposal.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** A new application starts as a draft with no average score: the schema already drops status and averageScore. */
export async function beforeCreate(input: CreateProposal, _ctx: HookContext): Promise<CreateProposal> {
  return input;
}

/** Only the applicant changes an application (permissions), and only while it is a draft. */
export async function beforeUpdate(row: Proposal, _change: Change<UpdateProposal>, _ctx: HookContext): Promise<void> {
  if (row.status !== "draft") {
    throw new HttpError(409, "An application can only be changed while it is a draft");
  }
}

/** The applicant may delete a draft, and nothing else. */
export async function beforeDelete(row: Proposal, _ctx: HookContext): Promise<void> {
  if (row.status !== "draft") {
    throw new HttpError(409, "Only a draft application can be deleted");
  }
}

/** Funding needs an average score of at least 7 (the guard already demands three scores). */
export async function fund(row: Proposal, _before: Proposal, _body: unknown, ctx: HookContext): Promise<Proposal> {
  const scores = await ctx.db.select({ score: reviews.score }).from(reviews).where(eq(reviews.proposalId, row.id));
  if (scores.length === 0) {
    throw new HttpError(409, "An application needs three scores before it can be funded");
  }
  const average = scores.reduce((s, r) => s + r.score, 0) / scores.length;
  if (average < 7) {
    throw new HttpError(409, "An application can only be funded with an average score of at least 7");
  }
  return row;
}
