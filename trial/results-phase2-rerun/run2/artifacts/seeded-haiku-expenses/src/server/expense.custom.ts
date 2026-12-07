// Hand-written rules for Expense: the hooks the generated router calls and the handlers of its custom actions.
import { and, eq, inArray, ne } from "drizzle-orm";
import { costCentres } from "../db/cost-centre-schema.ts";
import { expenses, type Expense } from "../db/expense-schema.ts";
import type { CreateExpense, UpdateExpense } from "../shared/expense.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** Amounts are whole cents: at most two decimals. */
function atMostTwoDecimals(n: number): boolean {
  return Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

/** The checks shared by create and update: cents, no future day, a cost centre that exists. */
async function checkInput(input: { amount?: number; spentOn?: string; costCentreId?: string }, ctx: HookContext): Promise<void> {
  if (input.amount !== undefined && !atMostTwoDecimals(input.amount)) {
    throw new HttpError(400, "Amount (EUR) can have at most 2 decimals");
  }
  if (input.spentOn !== undefined && input.spentOn > todayUtc()) {
    throw new HttpError(400, "Spent on can't be a future day");
  }
  if (input.costCentreId !== undefined) {
    const found = await ctx.db.select({ id: costCentres.id }).from(costCentres).where(eq(costCentres.id, input.costCentreId)).limit(1);
    if (found.length === 0) throw new HttpError(400, "Choose a cost centre that exists");
  }
}

/**
 * Runs on POST /expenses after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateExpense, ctx: HookContext): Promise<CreateExpense> {
  await checkInput(input, ctx);
  return input;
}

/**
 * Runs on PATCH /expenses/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: Expense, change: Change<UpdateExpense>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  if (row.status !== "draft") throw new HttpError(409, "Only a draft expense can be changed");
  await checkInput(change.input, ctx);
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
 * transaction (ctx.db), with the moved row, the row before and the request body. A throw undoes the move too.
 */
export async function submit(row: Expense, _before: Expense, _body: unknown, _ctx: HookContext): Promise<Expense> {
  if (row.amount > 25 && !row.receipt) {
    throw new HttpError(409, "Attach a receipt before sending in an expense over 25 euros");
  }
  return row;
}

/**
 * The effect of the transition POST /expenses/:id/approve (submitted -> approved): runs after the row moved, in the same
 * transaction (ctx.db). The approved row counts itself, so the other approved and paid rows of its cost centre are
 * summed without it. A throw undoes the move too.
 * NOT YET IMPLEMENTED: recording approvedBy and refusing a manager's own expense need the caller's id, which the
 * hook context does not carry.
 */
export async function approve(row: Expense, _before: Expense, _body: unknown, ctx: HookContext): Promise<Expense> {
  const [centre] = await ctx.db
    .select({ budget: costCentres.budget })
    .from(costCentres)
    .where(eq(costCentres.id, row.costCentreId))
    .limit(1);
  const others = await ctx.db
    .select({ amount: expenses.amount })
    .from(expenses)
    .where(and(eq(expenses.costCentreId, row.costCentreId), inArray(expenses.status, ["approved", "paid"]), ne(expenses.id, row.id)));
  // Whole cents, so the sum has no float error.
  const usedCents = others.reduce((sum, e) => sum + Math.round(e.amount * 100), 0);
  const budgetCents = centre ? Math.round(centre.budget * 100) : 0;
  if (usedCents + Math.round(row.amount * 100) > budgetCents) {
    throw new HttpError(409, "Approving this expense would take its cost centre over budget");
  }
  return row;
}

/**
 * The effect of the transition POST /expenses/:id/reject (submitted -> rejected): nothing more than the move.
 */
export async function reject(row: Expense, _before: Expense, _body: unknown, _ctx: HookContext): Promise<Expense> {
  return row;
}
