// Hand-written rules for CostCentre: the hooks the generated router calls.
// - A code is two capital letters, a dash and three digits (CC-104): else 400.
// - A budget is in whole cents: else 400.
import type { CostCentre } from "../db/cost-centre-schema.ts";
import type { CreateCostCentre, UpdateCostCentre } from "../shared/cost-centre.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

const CODE = /^[A-Z]{2}-\d{3}$/;

function checkCode(code: string | undefined): void {
  if (code !== undefined && !CODE.test(code)) {
    throw new HttpError(400, "Code must be two capital letters, a dash and three digits, like CC-104");
  }
}

function checkCents(budget: number | undefined): void {
  if (budget !== undefined && Math.abs(Math.round(budget * 100) - budget * 100) > 1e-6) {
    throw new HttpError(400, "Yearly budget (EUR) can have at most 2 decimals");
  }
}

export async function beforeCreate(input: CreateCostCentre, _ctx: HookContext): Promise<CreateCostCentre> {
  checkCode(input.code);
  checkCents(input.budget);
  return input;
}

export async function beforeUpdate(_row: CostCentre, change: Change<UpdateCostCentre>, _ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  checkCode(change.input.code);
  checkCents(change.input.budget);
}
