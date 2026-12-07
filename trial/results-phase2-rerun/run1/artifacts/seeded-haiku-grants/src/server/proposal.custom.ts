// Hand-written rules for Proposal: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { eq } from "drizzle-orm";
import type { Proposal } from "../db/proposal-schema.ts";
import { reviews } from "../db/review-schema.ts";
import type { CreateProposal, UpdateProposal } from "../shared/proposal.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

const MIN_FUNDING_AVERAGE = 7;

/**
 * Runs on POST /proposals after the body validated, before the insert. The status is server-set (the draft default),
 * so nothing here needs to change the input.
 */
export async function beforeCreate(input: CreateProposal, _ctx: HookContext): Promise<CreateProposal> {
  return input;
}

/**
 * Runs on PATCH /proposals/:id. The applicant may change an application only while it is a draft.
 */
export async function beforeUpdate(row: Proposal, _change: Change<UpdateProposal>, _ctx: HookContext): Promise<void> {
  if (row.status !== "draft") {
    throw new HttpError(409, "Only a draft application can be changed");
  }
}

/**
 * Runs on DELETE /proposals/:id. The applicant may delete an application only while it is a draft.
 */
export async function beforeDelete(row: Proposal, _ctx: HookContext): Promise<void> {
  if (row.status !== "draft") {
    throw new HttpError(409, "Only a draft application can be deleted");
  }
}

/**
 * The effect of POST /proposals/:id/fund (in-review -> funded). The transition's guard already requires three scores;
 * funding also requires their average to be at least 7. A throw undoes the move.
 */
export async function fund(row: Proposal, _before: Proposal, _body: unknown, ctx: HookContext): Promise<Proposal> {
  const scores = await ctx.db.select({ score: reviews.score }).from(reviews).where(eq(reviews.proposalId, row.id));
  if (scores.length < 3) {
    throw new HttpError(409, "An application needs three scores before it can be funded");
  }
  const average = scores.reduce((sum, s) => sum + s.score, 0) / scores.length;
  if (average < MIN_FUNDING_AVERAGE) {
    throw new HttpError(409, "Only an application whose average score is at least 7 can be funded");
  }
  return row;
}
