// Hand-written rules for ClaimItem: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { eq } from "drizzle-orm";
import type { ClaimItem } from "../db/claim-item-schema.ts";
import { claims } from "../db/claim-schema.ts";
import type { CreateClaimItem, UpdateClaimItem } from "../shared/claim-item.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** An item may only be put on a claim that exists (400 otherwise) and is still a draft (409 otherwise). */
async function requireDraftClaim(claimId: string, ctx: HookContext): Promise<void> {
  const [claim] = await ctx.db.select({ id: claims.id, status: claims.status }).from(claims).where(eq(claims.id, claimId));
  if (!claim) throw new HttpError(400, `claimId: no claim ${claimId}`);
  if (claim.status !== "draft") {
    throw new HttpError(409, `the claim is ${claim.status}: its items are frozen once it has been sent in`);
  }
}

/**
 * Runs on POST /claim-items after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateClaimItem, ctx: HookContext): Promise<CreateClaimItem> {
  await requireDraftClaim(input.claimId, ctx);
  return input;
}

/**
 * Runs on PATCH /claim-items/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: ClaimItem, change: Change<UpdateClaimItem>, ctx: HookContext): Promise<void> {
  // The claim the item is on now must still be a draft.
  await requireDraftClaim(row.claimId, ctx);
  // Moving the item to another claim: that claim must exist and be a draft too.
  if (change.op !== "counter" && change.input.claimId !== undefined && change.input.claimId !== row.claimId) {
    await requireDraftClaim(change.input.claimId, ctx);
  }
}
