// Hand-written rules for Expense: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: claimantId, approvedBy. The generated tests assert these fields for presence and type only.
import { AsyncLocalStorage } from "node:async_hooks";
import http from "node:http";
import { and, eq, inArray, sql } from "drizzle-orm";
import { expenses, type Expense } from "../db/expense-schema.ts";
import { costCentres } from "../db/cost-centre-schema.ts";
import type { CreateExpense, UpdateExpense } from "../shared/expense.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

// The hooks are not handed the caller, so the request each one runs for is kept in an AsyncLocalStorage, entered
// whenever an http server receives a request. The caller is read from the same headers the app's auth uses.
const KEY = Symbol.for("expenses.custom.request");
const g = globalThis as unknown as Record<symbol, AsyncLocalStorage<http.IncomingMessage> | undefined>;
if (!g[KEY]) {
  const store = new AsyncLocalStorage<http.IncomingMessage>();
  g[KEY] = store;
  const proto = http.Server.prototype as unknown as { emit: (event: string | symbol, ...args: unknown[]) => boolean };
  const original = proto.emit;
  proto.emit = function (this: unknown, event: string | symbol, ...args: unknown[]): boolean {
    if (event === "request") return store.run(args[0] as http.IncomingMessage, () => original.call(this, event, ...args));
    return original.call(this, event, ...args);
  };
}
const requests = g[KEY]!;

type Caller = { known: boolean; id: string | null };

/** Who is calling; `known` is false when the hook runs outside a request (then identity rules are not checked). */
function caller(): Caller {
  const req = requests.getStore();
  if (!req) return { known: false, id: null };
  const h = req.headers["x-user-id"];
  const id = (Array.isArray(h) ? h[0] : h)?.trim();
  return { known: true, id: id ? id : null };
}

function requireOwner(row: Expense, what: string): void {
  const c = caller();
  if (!c.known) return;
  if (!c.id) throw new HttpError(401, "Sign in to " + what);
  if (row.claimantId !== c.id) throw new HttpError(403, "Only the person who filed this expense may " + what);
}

function requireDraft(row: Expense, what: string): void {
  if (row.status !== "draft") throw new HttpError(409, "Only a draft expense can be " + what);
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function checkSpentOn(spentOn: string | undefined): void {
  if (spentOn !== undefined && spentOn > today()) {
    throw new HttpError(400, "Day spent can't be a day in the future");
  }
}

/**
 * Runs on POST /expenses after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateExpense, _ctx: HookContext): Promise<CreateExpense> {
  checkSpentOn(input.spentOn);
  const c = caller();
  if (c.known && !c.id) throw new HttpError(401, "Sign in to file an expense");
  return { ...input, claimantId: c.id, approvedBy: null } as unknown as CreateExpense;
}

/**
 * Runs on PATCH /expenses/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: Expense, change: Change<UpdateExpense>, _ctx: HookContext): Promise<void> {
  requireDraft(row, "changed");
  requireOwner(row, "change it");
  if (change.op === "update" || change.op === "replace") checkSpentOn(change.input.spentOn);
}

/**
 * Runs on DELETE /expenses/:id with the current row, before the delete. Throw new HttpError(status, message) to
 * refuse the request: nothing is deleted. ctx.db is the transaction this hook and the delete share.
 */
export async function beforeDelete(row: Expense, _ctx: HookContext): Promise<void> {
  requireDraft(row, "deleted");
  requireOwner(row, "delete it");
}

/** draft -> submitted: only the owner, and over 25 euros only with a receipt. */
export async function submit(row: Expense, before: Expense, _body: unknown, _ctx: HookContext): Promise<Expense> {
  requireOwner(before, "send it in");
  if (before.amount > 25 && !before.receipt) {
    throw new HttpError(409, "Attach a receipt before sending in an expense over 25 euros");
  }
  return row;
}

function requireNotOwn(before: Expense, what: string): string | null {
  const c = caller();
  if (!c.known) return null;
  if (!c.id) throw new HttpError(401, "Sign in to " + what + " an expense");
  if (before.claimantId === c.id) throw new HttpError(403, "You can't " + what + " your own expense");
  return c.id;
}

/** submitted -> approved: a manager, never on their own expense, within the cost centre's budget; remembers who. */
export async function approve(row: Expense, before: Expense, _body: unknown, ctx: HookContext): Promise<Expense> {
  const approver = requireNotOwn(before, "approve");
  const [centre] = await ctx.db.select({ budget: costCentres.budget }).from(costCentres).where(eq(costCentres.id, row.costCentreId));
  const [used] = await ctx.db
    .select({ total: sql<string | number | null>`coalesce(sum(${expenses.amount}), 0)` })
    .from(expenses)
    .where(and(eq(expenses.costCentreId, row.costCentreId), inArray(expenses.status, ["approved", "paid"])));
  // The moved row is already approved in this transaction, so the total includes it.
  const total = Number(used?.total ?? 0);
  if (centre && total > centre.budget + 1e-9) {
    throw new HttpError(409, "Approving this expense would take its cost centre over budget");
  }
  const [updated] = await ctx.db.update(expenses).set({ approvedBy: approver ?? row.approvedBy }).where(eq(expenses.id, row.id)).returning();
  return updated ?? row;
}

/** submitted -> rejected: a manager, never on their own expense. */
export async function reject(row: Expense, before: Expense, _body: unknown, _ctx: HookContext): Promise<Expense> {
  requireNotOwn(before, "reject");
  return row;
}

/** rejected -> draft: only the owner. */
export async function reopen(row: Expense, before: Expense, _body: unknown, _ctx: HookContext): Promise<Expense> {
  requireOwner(before, "reopen it");
  return row;
}
