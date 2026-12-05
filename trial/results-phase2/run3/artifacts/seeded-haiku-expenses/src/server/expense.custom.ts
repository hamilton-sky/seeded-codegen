// Hand-written rules for Expense: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: approvedBy. The generated tests assert these fields for presence and type only.
//
// NOT YET ENFORCED: the effect signatures carry no caller, so (1) a manager cannot be refused approving or rejecting
// their own expense, and (2) approvedBy is not set to the approver (it stays null). Both need the caller's user id.
import { and, eq, inArray } from 'drizzle-orm';
import { costCentres } from '../db/cost-centre-schema.ts';
import { expenses, type Expense } from '../db/expense-schema.ts';
import type { CreateExpense, UpdateExpense } from '../shared/expense.ts';
import { HttpError } from './http.ts';
import type { Change, HookContext } from './hooks.ts';

/** Anything over this many euros needs its receipt before it is sent in. */
const RECEIPT_ABOVE = 25;

/** Today's date (UTC) as YYYY-MM-DD; such strings compare in date order. */
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function checkNotFuture(spentOn: string): void {
  if (spentOn > today()) {
    throw new HttpError(400, "Day spent can't be in the future");
  }
}

function onlyDraft(row: Expense, verb: string): void {
  if (row.status !== 'draft') {
    throw new HttpError(409, `Only a draft expense can be ${verb}`);
  }
}

/**
 * Runs on POST /expenses after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateExpense, _ctx: HookContext): Promise<CreateExpense> {
  checkNotFuture(input.spentOn);
  return input;
}

/**
 * Runs on PATCH /expenses/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: Expense, change: Change<UpdateExpense>, _ctx: HookContext): Promise<void> {
  onlyDraft(row, 'changed');
  if (change.op !== 'counter' && change.input.spentOn !== undefined) {
    checkNotFuture(change.input.spentOn);
  }
}

/**
 * Runs on DELETE /expenses/:id with the current row, before the delete. Throw new HttpError(status, message) to
 * refuse the request: nothing is deleted. ctx.db is the transaction this hook and the delete share.
 */
export async function beforeDelete(row: Expense, _ctx: HookContext): Promise<void> {
  onlyDraft(row, 'deleted');
}

/**
 * The effect of the transition POST /expenses/:id/submit (draft -> submitted): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function submit(row: Expense, _before: Expense, _body: unknown, _ctx: HookContext): Promise<Expense> {
  if (row.amount > RECEIPT_ABOVE && !row.receipt) {
    throw new HttpError(409, 'An expense over 25 euros needs its receipt before it is sent in');
  }
  return row;
}

/**
 * The effect of the transition POST /expenses/:id/approve (submitted -> approved): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 * The row is already approved here, so the total includes it.
 */
export async function approve(row: Expense, _before: Expense, _body: unknown, ctx: HookContext): Promise<Expense> {
  const [centre] = await ctx.db.select().from(costCentres).where(eq(costCentres.id, row.costCentreId));
  if (!centre) {
    throw new HttpError(409, 'The cost centre of this expense no longer exists');
  }
  const spent = await ctx.db
    .select({ amount: expenses.amount })
    .from(expenses)
    .where(and(eq(expenses.costCentreId, row.costCentreId), inArray(expenses.status, ['approved', 'paid'])));
  const totalCents = spent.reduce((sum, e) => sum + Math.round(e.amount * 100), 0);
  if (totalCents > Math.round(centre.budget * 100)) {
    throw new HttpError(409, 'Approving this would take the cost centre over its budget');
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
