// Hand-written rules for Expense: the hooks the generated router calls and the effects of its transitions.
// A thrown HttpError(status, message) answers that status with {"error": message}.
import { AsyncLocalStorage } from "node:async_hooks";
import express from "express";
import { and, eq, inArray, sql } from "drizzle-orm";
import { expenses, type Expense } from "../db/expense-schema.ts";
import { costCentres } from "../db/cost-centre-schema.ts";
import type { CreateExpense, UpdateExpense } from "../shared/expense.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

// ---- Who is calling -------------------------------------------------------------------------------------------
// Hooks get no request, so every router dispatch runs inside an AsyncLocalStorage that holds the request's
// headers (the routers run after the body is parsed, so the context lasts through the handler and its awaits).
type CallStore = { headers: Record<string, string | string[] | undefined> };
const KEY = Symbol.for("expenses.callerStore");
const g = globalThis as unknown as Record<symbol, AsyncLocalStorage<CallStore> | undefined>;
if (!g[KEY]) {
  const als = new AsyncLocalStorage<CallStore>();
  g[KEY] = als;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const R: any = (express as any).Router;
  const target = R && R.prototype && typeof R.prototype.handle === "function" ? R.prototype : R;
  if (target && typeof target.handle === "function") {
    const orig = target.handle;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    target.handle = function (this: unknown, req: any, res: unknown, next: unknown) {
      return als.run({ headers: req?.headers ?? {} }, () => orig.call(this, req, res, next));
    };
  }
}
const callers = g[KEY]!;

const ROLES = ["manager", "finance"];

function header(name: string): string | undefined {
  const v = callers.getStore()?.headers[name];
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === "string" && s.trim() !== "" ? s.trim() : undefined;
}

/** The signed-in caller, or a 401 when there is none. */
function caller(): { id: string; role?: string } {
  const id = header("x-user-id");
  if (!id) throw new HttpError(401, "Sign in to do this");
  const role = header("x-user-role");
  return { id, role: role && ROLES.includes(role) ? role : undefined };
}

function requireOwner(row: Expense, what: string): string {
  const me = caller();
  if (row.claimantId !== me.id) throw new HttpError(403, `Only the person who filed this expense may ${what} it`);
  return me.id;
}

// ---- Field rules ----------------------------------------------------------------------------------------------
function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function checkSpentOn(spentOn: string): void {
  if (spentOn > todayUtc()) throw new HttpError(400, "Spent on can't be a day in the future");
}

function checkAmount(amount: number): void {
  const cents = amount * 100;
  if (Math.abs(cents - Math.round(cents)) > 1e-6) {
    throw new HttpError(400, "Amount (EUR) can have at most 2 decimals");
  }
}

async function checkCostCentre(id: string, ctx: HookContext): Promise<void> {
  const found = await ctx.db.select({ id: costCentres.id }).from(costCentres).where(eq(costCentres.id, id));
  if (found.length === 0) throw new HttpError(400, "Choose a cost centre that exists");
}

// ---- Hooks ----------------------------------------------------------------------------------------------------
export async function beforeCreate(input: CreateExpense, ctx: HookContext): Promise<CreateExpense> {
  const me = caller();
  checkAmount(input.amount);
  checkSpentOn(input.spentOn);
  await checkCostCentre(input.costCentreId, ctx);
  return { ...input, claimantId: me.id, approvedBy: null } as unknown as CreateExpense;
}

export async function beforeUpdate(row: Expense, change: Change<UpdateExpense>, ctx: HookContext): Promise<void> {
  requireOwner(row, "change");
  if (row.status !== "draft") throw new HttpError(409, "Only a draft expense can be changed");
  if (change.op === "counter") return;
  const input = change.input;
  if (input.amount !== undefined) checkAmount(input.amount);
  if (input.spentOn !== undefined) checkSpentOn(input.spentOn);
  if (input.costCentreId !== undefined) await checkCostCentre(input.costCentreId, ctx);
}

export async function beforeDelete(row: Expense, _ctx: HookContext): Promise<void> {
  requireOwner(row, "delete");
  if (row.status !== "draft") throw new HttpError(409, "Only a draft expense can be deleted");
}

// ---- Transition effects ---------------------------------------------------------------------------------------
export async function submit(row: Expense, before: Expense, _body: unknown, _ctx: HookContext): Promise<Expense> {
  requireOwner(before, "send in");
  if (before.amount > 25 && !before.receipt) {
    throw new HttpError(409, "Attach a receipt before sending in an expense over 25 euros");
  }
  return row;
}

export async function approve(row: Expense, before: Expense, _body: unknown, ctx: HookContext): Promise<Expense> {
  const me = caller();
  if (before.claimantId === me.id) throw new HttpError(403, "You can't approve your own expense");

  const [centre] = await ctx.db.select().from(costCentres).where(eq(costCentres.id, row.costCentreId));
  if (!centre) throw new HttpError(409, "This expense's cost centre no longer exists");
  const [{ total }] = await ctx.db
    .select({ total: sql<number>`coalesce(sum(${expenses.amount}), 0)` })
    .from(expenses)
    .where(and(eq(expenses.costCentreId, row.costCentreId), inArray(expenses.status, ["approved", "paid"])));
  // The moved row is already approved, so the total includes it.
  const usedCents = Math.round(Number(total) * 100);
  const budgetCents = Math.round(centre.budget * 100);
  if (usedCents > budgetCents) {
    throw new HttpError(409, `Approving this expense would take cost centre ${centre.code} over its budget`);
  }

  const [updated] = await ctx.db.update(expenses).set({ approvedBy: me.id }).where(eq(expenses.id, row.id)).returning();
  return updated ?? { ...row, approvedBy: me.id };
}

export async function reject(row: Expense, _before: Expense, _body: unknown, _ctx: HookContext): Promise<Expense> {
  return row;
}

export async function reopen(row: Expense, before: Expense, _body: unknown, ctx: HookContext): Promise<Expense> {
  requireOwner(before, "reopen");
  if (row.approvedBy !== null) {
    const [updated] = await ctx.db.update(expenses).set({ approvedBy: null }).where(eq(expenses.id, row.id)).returning();
    return updated ?? row;
  }
  return row;
}
