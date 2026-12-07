// Hand-written rules for CostCentre: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
import type { CostCentre } from "../db/cost-centre-schema.ts";
import type { CreateCostCentre, UpdateCostCentre } from "../shared/cost-centre.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** A code is two capital letters, a dash and three digits: CC-104. Uniqueness is the generator's `unique` rule. */
const CODE_PATTERN = /^[A-Z]{2}-\d{3}$/;

function checkCode(code: string): void {
  if (!CODE_PATTERN.test(code)) {
    throw new HttpError(400, "Code must look like CC-104: two capital letters, a dash and three digits");
  }
}

/**
 * Runs on POST /cost-centres after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateCostCentre, _ctx: HookContext): Promise<CreateCostCentre> {
  checkCode(input.code);
  return input;
}

/**
 * Runs on PATCH /cost-centres/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(_row: CostCentre, change: Change<UpdateCostCentre>, _ctx: HookContext): Promise<void> {
  if (change.op !== "counter" && change.input.code !== undefined) {
    checkCode(change.input.code);
  }
}
