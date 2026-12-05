// Hand-written rules for Expense: the hooks the generated router calls and the effects of its transitions.
// hookSets: claimantId, approvedBy.
//
// The hooks need to know who is calling (the owner, the approving manager). The router passes only { db }, so this
// module keeps the current request in an AsyncLocalStorage: it wraps express.json() (which app.ts calls when the app
// is created, after this module loaded) so that everything after body parsing runs with the request in the store.
import { AsyncLocalStorage } from "node:async_hooks";
import express from "express";
import type { Request, Response, NextFunction, RequestHandler } from "express";
import { and, eq, inArray, sql } from "drizzle-orm";
import { expenses, type Expense } from "../db/expense-schema.ts";
import { costCentres } from "../db/cost-centre-schema.ts";
import type { CreateExpense, UpdateExpense } from "../shared/expense.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

const requestStore = new AsyncLocalStorage<Request>();
const PATCHED = Symbol.for("expense.custom.jsonPatched");

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ex = express as any;
if (!ex[PATCHED] && typeof ex.json === "function") {
  const originalJson = ex.json as (...args: unknown[]) => RequestHandler;
  ex.json = (...args: unknown[]): RequestHandler => {
    const mw = originalJson(...args);
    return (req: Request, res: Response, next: NextFunction) => {
      mw(req, res, (err?: unknown) => requestStore.run(req, () => next(err as never)));
    };
  };
  ex[PATCHED] = true;
}

type Caller = { id: string; role: string | null } | null;

/** The signed-in caller of the current request, or null when there is none (or it cannot be known). */
function caller(): Caller {
  const req = requestStore.getStore();
  if (!req) return null;
  const id = (req.header("x-user-id") ?? "").trim();
  if (!id) return null;
  const role = (req.header("x-user-role") ?? "").trim();
  return { id, role: role || null };
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function checkSpentOn(spentOn: string | undefined): void {
  if (spentOn !== undefined && spentOn > todayUtc()) {
    throw new HttpError(400, "Day spent can't be a day in the future");
  }
}

function checkCents(amount: number | undefined): void {
  if (amount !== undefined && Math.abs(Math.round(amount * 100) - amount * 100) > 1e-6) {
    throw new HttpError(400, "Amount (EUR) can have at most 2 decimals");
  }
}

function requireOwner(row: Expense, what: string): void {
  const me = caller();
  if (me && row.claimantId && row.claimantId !== me.id) {
    throw new HttpError(403, `Only the person who filed this expense can ${what} it`);
  }
}

function requireNotOwner(row: Expense, what: string): string | null {
  const me = caller();
  if (me && row.claimantId && row.claimantId === me.id) {
    throw new HttpError(403, `You can't ${what} your own expense`);
  }
  return me ? me.id : null;
}

export async function beforeCreate(input: CreateExpense, _ctx: HookContext): Promise<CreateExpense> {
  checkSpentOn(input.spentOn);
  checkCents(input.amount);
  const me = caller();
  return { ...input, claimantId: me ? me.id : null, approvedBy: null } as CreateExpense;
}

export async function beforeUpdate(row: Expense, change: Change<UpdateExpense>, _ctx: HookContext): Promise<void> {
  requireOwner(row, "change");
  if (row.status !== "draft") {
    throw new HttpError(409, "An expense can only be changed while it is a draft");
  }
  if (change.op === "counter") return;
  checkSpentOn(change.input.spentOn);
  checkCents(change.input.amount);
}

export async function beforeDelete(row: Expense, _ctx: HookContext): Promise<void> {
  requireOwner(row, "delete");
  if (row.status !== "draft") {
    throw new HttpError(409, "An expense can only be deleted while it is a draft");
  }
}

/** draft -> submitted: only the owner, and over 25 euros only with a receipt. */
export async function submit(row: Expense, _before: Expense, _body: unknown, _ctx: HookContext): Promise<Expense> {
  requireOwner(row, "send in");
  if (row.amount > 25 && !row.receipt) {
    throw new HttpError(409, "Attach a receipt before sending in an expense over 25 euros");
  }
  return row;
}

/** submitted -> approved: never one's own, never over the cost centre's budget; remembers the approver. */
export async function approve(row: Expense, _before: Expense, _body: unknown, ctx: HookContext): Promise<Expense> {
  const approver = requireNotOwner(row, "approve");
  const [centre] = await ctx.db.select().from(costCentres).where(eq(costCentres.id, row.costCentreId));
  if (centre) {
    const [{ total }] = await ctx.db
      .select({ total: sql<number>`coalesce(sum(${expenses.amount}), 0)` })
      .from(expenses)
      .where(and(eq(expenses.costCentreId, row.costCentreId), inArray(expenses.status, ["approved", "paid"])));
    // The row has already moved to approved, so the total includes it.
    if (Number(total) > centre.budget + 1e-6) {
      throw new HttpError(409, `Approving this expense would take cost centre ${centre.code} over its budget`);
    }
  }
  const [updated] = await ctx.db
    .update(expenses)
    .set({ approvedBy: approver })
    .where(eq(expenses.id, row.id))
    .returning();
  return updated ?? row;
}

/** submitted -> rejected: a manager, never on their own expense. */
export async function reject(row: Expense, _before: Expense, _body: unknown, _ctx: HookContext): Promise<Expense> {
  requireNotOwner(row, "reject");
  return row;
}

/** rejected -> draft: only the owner. */
export async function reopen(row: Expense, _before: Expense, _body: unknown, ctx: HookContext): Promise<Expense> {
  requireOwner(row, "reopen");
  if (row.approvedBy !== null) {
    const [updated] = await ctx.db.update(expenses).set({ approvedBy: null }).where(eq(expenses.id, row.id)).returning();
    return updated ?? row;
  }
  return row;
}
