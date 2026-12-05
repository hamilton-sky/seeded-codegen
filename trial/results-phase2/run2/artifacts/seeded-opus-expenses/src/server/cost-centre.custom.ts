// Hand-written rules for CostCentre: the hooks the generated router calls.
// A thrown HttpError(status, message) answers that status with {"error": message}.
import type { CostCentre } from "../db/cost-centre-schema.ts";
import type { CreateCostCentre, UpdateCostCentre } from "../shared/cost-centre.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

const CODE = /^[A-Z]{2}-[0-9]{3}$/;

function checkCode(code: string | undefined): void {
  if (code !== undefined && !CODE.test(code)) {
    throw new HttpError(400, "Code must be two capital letters, a dash and three digits, like CC-104");
  }
}

function checkBudget(budget: number | undefined): void {
  if (budget !== undefined && Math.abs(Math.round(budget * 100) - budget * 100) > 1e-6) {
    throw new HttpError(400, "Yearly budget (EUR) can have at most 2 decimals");
  }
}

/** Refuses a code not like CC-104 and a budget with more than two decimals. */
export async function beforeCreate(input: CreateCostCentre, _ctx: HookContext): Promise<CreateCostCentre> {
  checkCode(input.code);
  checkBudget(input.budget);
  return input;
}

/** Same checks on a change. */
export async function beforeUpdate(_row: CostCentre, change: Change<UpdateCostCentre>, _ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  checkCode(change.input.code);
  checkBudget(change.input.budget);
}
