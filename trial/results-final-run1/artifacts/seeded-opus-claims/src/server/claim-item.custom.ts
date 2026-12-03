// Hand-written rules for ClaimItem: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { eq } from "drizzle-orm";
import type { ClaimItem } from "../db/claim-item-schema.ts";
import { claims } from "../db/claim-schema.ts";
import type { CreateClaimItem, UpdateClaimItem } from "../shared/claim-item.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

async function loadClaim(claimId: string, ctx: HookContext) {
  const [claim] = await ctx.db.select().from(claims).where(eq(claims.id, claimId)).limit(1);
  if (!claim) throw new HttpError(400, `claim ${claimId} does not exist`);
  return claim;
}

function requireDraft(status: string): void {
  if (status !== "draft") {
    throw new HttpError(409, "a claim's items are frozen once it has been sent in");
  }
}

/**
 * Runs on POST /claim-items after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateClaimItem, ctx: HookContext): Promise<CreateClaimItem> {
  const claim = await loadClaim(input.claimId, ctx);
  requireDraft(claim.status);
  return { ...input, description: input.description.trim() };
}

/**
 * Runs on PATCH /claim-items/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: ClaimItem, change: Change<UpdateClaimItem>, ctx: HookContext): Promise<void> {
  // The item's current claim must still be a draft: items are frozen once the claim is sent in.
  const current = await loadClaim(row.claimId, ctx);
  requireDraft(current.status);
  if (change.op === "counter") return;
  const targetId = change.input.claimId;
  if (targetId !== undefined && targetId !== row.claimId) {
    const target = await loadClaim(targetId, ctx);
    requireDraft(target.status);
    // An item may only move between claims of the same claimant: nobody adds items to someone else's claim.
    if (target.claimantId !== current.claimantId) {
      throw new HttpError(403, "an item can only be moved to another claim of the same claimant");
    }
  }
}
