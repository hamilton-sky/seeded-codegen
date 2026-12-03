// Hand-written rules for ClaimItem: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import type { CreateClaimItem } from "../shared/claim-item.ts";
import type { HookContext } from "./hooks.ts";

/**
 * Runs on POST /claim-items after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 *
 * The spec already refuses adding an item to a claim that is not a draft (whileParent on claimId), and computes
 * amount from quantity * unitPrice. Items are added by the signed-in user, recorded as addedBy.
 */
export async function beforeCreate(input: CreateClaimItem, _ctx: HookContext): Promise<CreateClaimItem> {
  return input;
}
