// Hand-written rules for Expense: the hooks the generated router calls and the effects of its transitions.
// A thrown HttpError(status, message) answers that status with {"error": message}.
import { AsyncLocalStorage } from "node:async_hooks";
import express from "express";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { expenses, type Expense } from "../db/expense-schema.ts";
import { costCentres } from "../db/cost-centre-schema.ts";
import type { CreateExpense, UpdateExpense } from "../shared/expense.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

// Hooks get no request, so the caller's headers are kept per request in an AsyncLocalStorage. Every express app
// copies `handle` from express.application when it is made; this module is loaded (through the router) before
// createApp runs, so wrapping it here covers every request.
type Caller = { id?: string; role?: string };
const callers = new AsyncLocalStorage<Caller>();
const proto = (express as unknown as { application: Record<string, unknown> }).application;
if (!proto.__expenseCallerPatched) {
  const orig = proto.handle as (this: unknown, req: any, res: any, cb: any) => unknown;
  proto.handle = function (this: unknown, req: any, res: any, cb: any) {
    const h = (name: string): string | undefined => {
      const v = req?.headers?.[name];
      const s = Array.isArray(v) ? v[0] : v;
      return typeof s === "string" && s.trim() !== "" ? s.trim() : undefined;
    };
    return callers.run({ id: h("x-user-id"), role: h("x-user-role") }, () => orig.call(this, req, res, cb));
  };
  proto.__expenseCallerPatched = true;
}

function caller(): Caller {
  return callers.getStore() ?? {};
}

function callerId(): string {
  const id = caller().id;
  if (!id) throw new HttpError(401, "Sign in with your user name first");
  return id;
}

const today = (): string => new Date().toISOString().slice(0, 10);
const cents = (n: number): number => Math.round(n * 100);

function checkAmount(amount: number | undefined): void {
  if (amount !== undefined && Math.abs(cents(amount) - amount * 100) > 1e-6) {
    throw new HttpError(400, "Amount (EUR) can have at most 2 decimals");
  }
}

function checkSpentOn(spentOn: string | undefined): void {
  if (spentOn !== undefined && spentOn > today()) {
    throw new HttpError(400, "Spent on can't be a day in the future");
  }
}

function mustOwn(row: Expense, what: string): void {
  if (row.claimantId !== callerId()) throw new HttpError(403, `Only the person who filed this expense can ${what} it`);
}

async function save(ctx: HookContext, id: string, set: Partial<Expense>): Promise<Expense> {
  const rows = await ctx.db.update(expenses).set(set).where(eq(expenses.id, id)).returning();
  const row = rows[0];
  if (!row) throw new HttpError(404, "Expense not found");
  return row;
}

/** The expense belongs to whoever files it; whole cents only; never a day in the future. */
export async function beforeCreate(input: CreateExpense, _ctx: HookContext): Promise<CreateExpense> {
  const claimantId = callerId();
  checkAmount(input.amount);
  checkSpentOn(input.spentOn);
  return { ...input, claimantId, approvedBy: null } as unknown as CreateExpense;
}

/** Only the owner changes an expense, and only while it is a draft. */
export async function beforeUpdate(row: Expense, change: Change<UpdateExpense>, _ctx: HookContext): Promise<void> {
  mustOwn(row, "change");
  if (row.status !== "draft") throw new HttpError(409, "Only a draft expense can be changed");
  if (change.op === "counter") return;
  checkAmount(change.input.amount);
  checkSpentOn(change.input.spentOn);
}

/** Only the owner deletes an expense, and only while it is a draft. */
export async function beforeDelete(row: Expense, _ctx: HookContext): Promise<void> {
  mustOwn(row, "delete");
  if (row.status !== "draft") throw new HttpError(409, "Only a draft expense can be deleted");
}

/** The owner sends it in; over 25 euros it needs a receipt. */
export async function submit(row: Expense, _before: Expense, _body: unknown, _ctx: HookContext): Promise<Expense> {
  mustOwn(row, "send in");
  if (cents(row.amount) > 2500 && !row.receipt) {
    throw new HttpError(409, "Attach a receipt before sending in an expense over 25 euros");
  }
  return row;
}

/** A manager approves, never their own expense, and never over the cost centre's budget. Remembers the approver. */
export async function approve(row: Expense, _before: Expense, _body: unknown, ctx: HookContext): Promise<Expense> {
  const me = callerId();
  if (row.claimantId === me) throw new HttpError(403, "You can't approve your own expense");
  const centres = await ctx.db.select().from(costCentres).where(eq(costCentres.id, row.costCentreId));
  const centre = centres[0];
  if (!centre) throw new HttpError(409, "The expense's cost centre no longer exists");
  const used = await ctx.db
    .select({ total: sql<string>`coalesce(sum(round(${expenses.amount} * 100)), 0)` })
    .from(expenses)
    .where(and(eq(expenses.costCentreId, row.costCentreId), inArray(expenses.status, ["approved", "paid"]), ne(expenses.id, row.id)));
  const total = Number(used[0]?.total ?? 0) + cents(row.amount);
  if (total > cents(centre.budget)) {
    throw new HttpError(409, `Approving this expense would take cost centre ${centre.code} over its budget`);
  }
  return save(ctx, row.id, { approvedBy: me });
}

/** The owner reopens a rejected expense as a draft. */
export async function reopen(row: Expense, _before: Expense, _body: unknown, ctx: HookContext): Promise<Expense> {
  mustOwn(row, "reopen");
  return save(ctx, row.id, { approvedBy: null });
}
