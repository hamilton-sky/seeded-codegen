// Hand-written rules for CostCentre: the hooks the generated router calls.
// A thrown HttpError(status, message) answers that status with {"error": message}.
import type { CostCentre } from "../db/cost-centre-schema.ts";
import type { CreateCostCentre, UpdateCostCentre } from "../shared/cost-centre.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** A cost centre code: two capital letters, a dash and three digits, like CC-104. */
const CODE = /^[A-Z]{2}-\d{3}$/;

function checkCode(code: string): void {
  if (!CODE.test(code)) {
    throw new HttpError(400, "Code must be two capital letters, a dash and three digits, like CC-104");
  }
}

export async function beforeCreate(input: CreateCostCentre, _ctx: HookContext): Promise<CreateCostCentre> {
  checkCode(input.code);
  return input;
}

export async function beforeUpdate(_row: CostCentre, change: Change<UpdateCostCentre>, _ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  if (change.input.code !== undefined) checkCode(change.input.code);
}
