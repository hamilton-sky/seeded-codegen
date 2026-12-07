// Hand-written rules for Expense: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: approvedBy. The generated tests assert these fields for presence and type only.
import { and, eq, inArray } from "drizzle-orm";
import type { Expense } from "../db/expense-schema.ts";
import { expenses } from "../db/expense-schema.ts";
import { costCentres } from "../db/cost-centre-schema.ts";
import type { CreateExpense, UpdateExpense } from "../shared/expense.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** Receipts are needed above this amount (euros) before an expense can be sent in. */
const RECEIPT_ABOVE = 25;

/** An amount is whole cents: 12.34 is fine, 12.345 is not. */
function checkCents(amount: number): void {
  const cents = amount * 100;
  if (Math.abs(cents - Math.round(cents)) > 1e-6) {
    throw new HttpError(400, "Amount (€) can have at most 2 decimals");
  }
}

/** The day spent is a YYYY-MM-DD string; it may not be after today (UTC). Such strings compare in date order. */
function checkSpentOn(day: string): void {
  const today = new Date().toISOString().slice(0, 10);
  if (day > today) {
    throw new HttpError(400, "Date spent can't be in the future");
  }
}

/**
 * Runs on POST /expenses after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateExpense, _ctx: HookContext): Promise<CreateExpense> {
  checkCents(input.amount);
  checkSpentOn(input.spentOn);
  return input;
}

/**
 * Runs on PATCH /expenses/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: Expense, change: Change<UpdateExpense>, _ctx: HookContext): Promise<void> {
  if (row.status !== "draft") {
    throw new HttpError(409, "Only a draft expense can be changed");
  }
  if (change.op !== "counter") {
    if (change.input.amount !== undefined) checkCents(change.input.amount);
    if (change.input.spentOn !== undefined) checkSpentOn(change.input.spentOn);
  }
}

/**
 * Runs on DELETE /expenses/:id with the current row, before the delete. Throw new HttpError(status, message) to
 * refuse the request: nothing is deleted. ctx.db is the transaction this hook and the delete share.
 */
export async function beforeDelete(row: Expense, _ctx: HookContext): Promise<void> {
  if (row.status !== "draft") {
    throw new HttpError(409, "Only a draft expense can be deleted");
  }
}

/**
 * The effect of the transition POST /expenses/:id/submit (draft -> submitted): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function submit(row: Expense, _before: Expense, _body: unknown, _ctx: HookContext): Promise<Expense> {
  if (row.amount > RECEIPT_ABOVE && !row.receipt) {
    throw new HttpError(409, "Attach a receipt before sending in an expense over 25 euros");
  }
  return row;
}

/**
 * The effect of the transition POST /expenses/:id/approve (submitted -> approved): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function approve(row: Expense, _before: Expense, _body: unknown, ctx: HookContext): Promise<Expense> {
  // Budget: the approved and paid expenses of this cost centre, this one included (it has moved in this transaction),
  // may not exceed its yearly budget. Both sides in cents, so the sum is exact.
  const [centre] = await ctx.db.select().from(costCentres).where(eq(costCentres.id, row.costCentreId));
  if (!centre) {
    throw new HttpError(409, "The expense's cost centre no longer exists");
  }
  const booked = await ctx.db
    .select({ amount: expenses.amount })
    .from(expenses)
    .where(and(eq(expenses.costCentreId, row.costCentreId), inArray(expenses.status, ["approved", "paid"])));
  const bookedCents = booked.reduce((sum, e) => sum + Math.round(e.amount * 100), 0);
  if (bookedCents > Math.round(centre.budget * 100)) {
    throw new HttpError(409, `Approving this expense would take ${centre.code} over its yearly budget`);
  }

  // Not yet written: no self-approval check and no approvedBy. Both need the signed-in approver's id, and this effect
  // is not given the caller. Refuse rather than approve without them (fails closed until the id is passed in).
  throw new HttpError(501, "approve needs the approver's id to refuse self-approval and set approvedBy: not wired yet");
}

/**
 * The effect of the transition POST /expenses/:id/reject (submitted -> rejected): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function reject(row: Expense, _before: Expense, _body: unknown, _ctx: HookContext): Promise<Expense> {
  return row;
}
