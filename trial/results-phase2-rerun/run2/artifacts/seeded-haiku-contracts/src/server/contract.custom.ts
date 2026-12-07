// Hand-written rules for Contract: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: noticeBy, endDate. The generated tests assert these fields for presence and type only.
import { eq } from "drizzle-orm";
import { contracts, type Contract } from "../db/contract-schema.ts";
import type { CreateContract, UpdateContract } from "../shared/contract.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** Pads a date-part number to the given width. */
function pad(n: number, width = 2): string {
  return String(n).padStart(width, "0");
}

/** Splits a YYYY-MM-DD date into year, month and day numbers. */
function parts(date: string): [number, number, number] {
  const [y = 0, m = 1, d = 1] = date.split("-").map(Number);
  return [y, m, d];
}

/** Today's date (UTC) as YYYY-MM-DD. */
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** The date `days` before a YYYY-MM-DD date (UTC arithmetic). */
function minusDays(date: string, days: number): string {
  const [y, m, d] = parts(date);
  const t = new Date(Date.UTC(y, m - 1, d - days));
  return `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** The date `months` after a YYYY-MM-DD date; a day past the month's end is clamped to its last day. */
function plusMonths(date: string, months: number): string {
  const [y, m, d] = parts(date);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = total % 12;
  const lastDay = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${pad(ny, 4)}-${pad(nm + 1)}-${pad(Math.min(d, lastDay))}`;
}

/** The last day we can give notice: the end date less the notice days. */
function noticeByFor(endDate: string, noticeDays: number): string {
  return minusDays(endDate, noticeDays);
}

/**
 * Runs on POST /contracts after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateContract, _ctx: HookContext): Promise<CreateContract> {
  const noticeDays = input.noticeDays ?? 60;
  // noticeBy is server-set: worked out from the end date and the notice days, never taken from the client.
  return { ...input, noticeBy: noticeByFor(input.endDate, noticeDays) } as CreateContract;
}

/**
 * Runs on PATCH /contracts/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: Contract, change: Change<UpdateContract>, _ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  if (row.status === "terminated" || row.status === "expired") {
    throw new HttpError(409, "A terminated or expired contract can't be changed");
  }
  const input = change.input as Record<string, unknown>;
  // The reference is set by the server once, when the contract is entered: a client's value is ignored.
  delete input.reference;
  delete input.status;
  // Recompute the last notice day from the merged row (stored values with the body over them).
  const endDate = (input.endDate as string | undefined) ?? row.endDate;
  const noticeDays = (input.noticeDays as number | undefined) ?? row.noticeDays;
  input.noticeBy = noticeByFor(endDate, noticeDays);
}

/**
 * Runs on DELETE /contracts/:id with the current row, before the delete. Throw new HttpError(status, message) to
 * refuse the request: nothing is deleted. ctx.db is the transaction this hook and the delete share.
 */
export async function beforeDelete(row: Contract, _ctx: HookContext): Promise<void> {
  if (row.status !== "draft") {
    throw new HttpError(409, "Only a draft contract can be deleted");
  }
}

/**
 * The effect of the transition POST /contracts/:id/activate (draft -> active): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function activate(row: Contract, _before: Contract, _body: unknown, _ctx: HookContext): Promise<Contract> {
  if (!row.document) {
    throw new HttpError(409, "Attach the signed contract (PDF) before activating");
  }
  return row;
}

/**
 * The effect of the transition POST /contracts/:id/renew (active -> active): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function renew(row: Contract, _before: Contract, _body: unknown, ctx: HookContext): Promise<Contract> {
  const endDate = plusMonths(row.endDate, row.renewalMonths);
  const [updated] = await ctx.db
    .update(contracts)
    .set({ endDate, noticeBy: noticeByFor(endDate, row.noticeDays) })
    .where(eq(contracts.id, row.id))
    .returning();
  if (!updated) throw new HttpError(404, "Contract not found");
  return updated;
}

/**
 * The effect of the transition POST /contracts/:id/terminate (active -> terminated): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function terminate(row: Contract, before: Contract, _body: unknown, _ctx: HookContext): Promise<Contract> {
  // Terminating is allowed up to and including the last notice day; after it the contract renews.
  if (before.noticeBy && today() > before.noticeBy) {
    throw new HttpError(409, "The last notice day has passed, so this contract renews and can't be terminated");
  }
  return row;
}

/**
 * The effect of the transition POST /contracts/:id/expire (active -> expired): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function expire(row: Contract, _before: Contract, _body: unknown, _ctx: HookContext): Promise<Contract> {
  if (!(row.endDate < today())) {
    throw new HttpError(409, "The end date has not passed yet, so this contract can't be marked expired");
  }
  return row;
}
