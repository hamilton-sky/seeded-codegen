// Hand-written rules for Expense: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: approvedBy. The generated tests assert these fields for presence and type only.
//
// Known gap: the effect of approve receives no caller identity (only the row, the row before, the body and the db
// context), so "a manager may not approve their own expense" and recording approvedBy cannot be written here yet.
// That needs the generator to pass the caller to effects. Until then approve only moves the status.
import type { Expense } from "../db/expense-schema.ts";
import type { CreateExpense, UpdateExpense } from "../shared/expense.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** The amount in euros has at most two decimals (whole cents). */
function isWholeCents(amount: number): boolean {
  return Math.abs(Math.round(amount * 100) - amount * 100) < 1e-7;
}

/** A calendar day (YYYY-MM-DD) that is not later than today (UTC). */
function checkSpentOn(spentOn: string): void {
  const today = new Date().toISOString().slice(0, 10);
  if (spentOn > today) {
    throw new HttpError(400, "Spent on can't be in the future");
  }
}

function checkAmount(amount: number): void {
  if (!isWholeCents(amount)) {
    throw new HttpError(400, "Amount (EUR) can have at most 2 decimals");
  }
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
  if (row.status !== "draft") {
    throw new HttpError(409, "Only a draft expense can be changed");
  }
  if (change.op === "update" || change.op === "replace") {
    if (change.input.amount !== undefined) checkAmount(change.input.amount);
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
  if (row.amount > 25 && !row.receipt) {
    throw new HttpError(409, "Attach a receipt before sending in an expense over 25 euros");
  }
  return row;
}

/**
 * The effect of the transition POST /expenses/:id/approve (submitted -> approved): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 * See the known gap at the top of this file: the approver's identity is not available here.
 */
export async function approve(row: Expense, _before: Expense, _body: unknown, _ctx: HookContext): Promise<Expense> {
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
