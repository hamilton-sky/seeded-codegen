// Hand-written rules for Review: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import type { Review } from "../db/review-schema.ts";
import type { CreateReview, UpdateReview } from "../shared/review.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/**
 * Runs on POST /reviews after the body validated, before the insert. The application must be in review (the
 * whileParent rule), and at most three scores may exist (the capacity rule).
 */
export async function beforeCreate(input: CreateReview, _ctx: HookContext): Promise<CreateReview> {
  return input;
}

/**
 * Runs on PATCH /reviews/:id. A score stays on its application: it may not be moved to another one.
 */
export async function beforeUpdate(row: Review, change: Change<UpdateReview>, _ctx: HookContext): Promise<void> {
  if (change.op === "counter") {
    return;
  }
  const proposalId = change.input.proposalId;
  if (proposalId !== undefined && proposalId !== row.proposalId) {
    throw new HttpError(409, "A score cannot be moved to another application");
  }
}
