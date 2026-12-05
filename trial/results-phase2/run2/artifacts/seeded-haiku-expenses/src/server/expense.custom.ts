// Hand-written rules for Expense: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
import { and, eq, inArray, sum } from "drizzle-orm";
import type { Expense } from "../db/expense-schema.ts";
import { expenses } from "../db/expense-schema.ts";
import { costCentres } from "../db/cost-centre-schema.ts";
import type { CreateExpense, UpdateExpense } from "../shared/expense.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** Receipts over this many euros must be attached before the expense is sent in. */
const RECEIPT_ABOVE = 25;

/** An amount is whole cents: 12.345 is not an amount. */
function checkAmount(amount: number): void {
  const cents = amount * 100;
  if (Math.abs(cents - Math.round(cents)) > 1e-6) throw new HttpError(400, "Amount (EUR) can have at most 2 decimals");
}

/** YYYY-MM-DD compares correctly as text. */
function checkSpentOn(day: string): void {
  const today = new Date().toISOString().slice(0, 10);
  if (day > today) throw new HttpError(400, "Spent on can't be in the future");
}

/**
 * Runs on POST /expenses after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateExpense, _ctx: HookContext): Promise<CreateExpense> {
  checkAmount(input.amount);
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
  if (row.status !== "draft") throw new HttpError(409, "Only a draft expense can be changed");
  if (change.op === "counter") return;
  if (change.input.amount !== undefined) checkAmount(change.input.amount);
  if (change.input.spentOn !== undefined) checkSpentOn(change.input.spentOn);
}

/**
 * Runs on DELETE /expenses/:id with the current row, before the delete. Throw new HttpError(status, message) to
 * refuse the request: nothing is deleted. ctx.db is the transaction this hook and the delete share.
 */
export async function beforeDelete(row: Expense, _ctx: HookContext): Promise<void> {
  if (row.status !== "draft") throw new HttpError(409, "Only a draft expense can be deleted");
}

/**
 * The effect of the transition POST /expenses/:id/submit (draft -> submitted): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function submit(row: Expense, _before: Expense, _body: unknown, _ctx: HookContext): Promise<Expense> {
  if (row.amount > RECEIPT_ABOVE && !row.receipt) {
    throw new HttpError(409, "An expense over 25 EUR needs a receipt before it is sent in");
  }
  return row;
}

/**
 * The effect of the transition POST /expenses/:id/approve (submitted -> approved): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 * The approval may not take the cost centre over its budget: the moved row already counts in the sum below.
 */
export async function approve(row: Expense, _before: Expense, _body: unknown, ctx: HookContext): Promise<Expense> {
  const [centre] = await ctx.db.select().from(costCentres).where(eq(costCentres.id, row.costCentreId));
  if (!centre) throw new HttpError(409, "The expense's cost centre no longer exists");
  const totals = await ctx.db
    .select({ total: sum(expenses.amount) })
    .from(expenses)
    .where(and(eq(expenses.costCentreId, row.costCentreId), inArray(expenses.status, ["approved", "paid"])));
  const total = totals[0]?.total;
  if (Number(total ?? 0) > centre.budget) {
    throw new HttpError(409, "Approving this expense would take the cost centre over its budget");
  }
  return row;
}

/**
 * The effect of the transition POST /expenses/:id/reject (submitted -> rejected): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function reject(row: Expense, _before: Expense, _body: unknown, _ctx: HookContext): Promise<Expense> {
  return row;
}
