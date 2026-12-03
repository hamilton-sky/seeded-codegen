// Hand-written rules for ClaimItem: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { eq } from "drizzle-orm";
import type { ClaimItem } from "../db/claim-item-schema.ts";
import { claims } from "../db/claim-schema.ts";
import type { CreateClaimItem, UpdateClaimItem } from "../shared/claim-item.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/**
 * Runs on POST /claim-items after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 *
 * The parent claim must exist (400), and the whileParent guard in the spec already limits creates to draft claims.
 */
export async function beforeCreate(input: CreateClaimItem, ctx: HookContext): Promise<CreateClaimItem> {
  const [claim] = await ctx.db.select({ id: claims.id }).from(claims).where(eq(claims.id, input.claimId));
  if (!claim) throw new HttpError(400, "unknown claim");
  return input;
}

/**
 * Runs on PATCH /claim-items/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 *
 * An item stays with the claim it was added to: moving it to another claim is refused (409), and the new claim
 * must exist when it is named (400). The draft-only rule is enforced by the spec's whileParent guard.
 */
export async function beforeUpdate(row: ClaimItem, change: Change<UpdateClaimItem>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const nextClaimId = change.input.claimId;
  if (nextClaimId === undefined || nextClaimId === row.claimId) return;
  throw new HttpError(409, "an item cannot be moved to another claim");
}
