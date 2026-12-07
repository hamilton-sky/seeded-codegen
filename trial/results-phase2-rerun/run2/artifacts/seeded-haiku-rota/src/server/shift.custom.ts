// Hand-written rules for Shift: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: spotsLeft. The generated tests assert these fields for presence and type only.
import { and, count, eq } from "drizzle-orm";
import { shifts, type Shift } from "../db/shift-schema.ts";
import { signups } from "../db/signup-schema.ts";
import type { CreateShift, UpdateShift } from "../shared/shift.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

const MAX_SHIFT_MS = 12 * 60 * 60 * 1000;

function ms(value: unknown): number {
  return new Date(String(value)).getTime();
}

function sameInstant(a: unknown, b: unknown): boolean {
  return a !== null && a !== undefined && b !== null && b !== undefined && ms(a) === ms(b);
}

/** A shift ends after it starts, and lasts at most 12 hours. */
function checkTimes(startsAt: string, endsAt: string): void {
  const start = ms(startsAt);
  const end = ms(endsAt);
  if (!(end > start)) throw new HttpError(400, "A shift must end after it starts");
  if (end - start > MAX_SHIFT_MS) throw new HttpError(400, "A shift can be at most 12 hours long");
}

async function confirmedCount(shiftId: string, ctx: HookContext): Promise<number> {
  const [row] = await ctx.db
    .select({ n: count() })
    .from(signups)
    .where(and(eq(signups.shiftId, shiftId), eq(signups.status, "confirmed")));
  return Number(row?.n ?? 0);
}

/**
 * Runs on POST /shifts after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateShift, _ctx: HookContext): Promise<CreateShift> {
  if (input.startsAt === undefined || input.endsAt === undefined) {
    throw new HttpError(400, "Starts and ends are required");
  }
  checkTimes(input.startsAt, input.endsAt);
  if (ms(input.startsAt) < Date.now()) throw new HttpError(400, "A new shift can't start in the past");
  // A new shift has no sign-ups yet, so every spot is free.
  return { ...input, spotsLeft: input.cap } as CreateShift;
}

/**
 * Runs on PATCH /shifts/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: Shift, change: Change<UpdateShift>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  if (row.status === "cancelled") {
    throw new HttpError(409, "A cancelled shift is kept as it is and can't be changed");
  }

  const input = change.input;
  const timesChange =
    (input.startsAt !== undefined && !sameInstant(input.startsAt, row.startsAt)) ||
    (input.endsAt !== undefined && !sameInstant(input.endsAt, row.endsAt));
  const filled = await confirmedCount(row.id, ctx);

  if (timesChange && filled > 0) {
    throw new HttpError(409, "The times can't change once someone has signed up");
  }

  const startsAt = input.startsAt ?? row.startsAt;
  const endsAt = input.endsAt ?? row.endsAt;
  if (startsAt !== null && endsAt !== null) checkTimes(String(startsAt), String(endsAt));

  if (input.cap !== undefined) {
    if (input.cap < filled) {
      throw new HttpError(409, "The shift can't take fewer people than have signed up");
    }
    // spotsLeft is server-set and not in the body, so it is kept here, in the same transaction.
    await ctx.db.update(shifts).set({ spotsLeft: input.cap - filled }).where(eq(shifts.id, row.id));
  }
}

/**
 * Runs on DELETE /shifts/:id with the current row, before the delete. Throw new HttpError(status, message) to
 * refuse the request: nothing is deleted. ctx.db is the transaction this hook and the delete share.
 */
export async function beforeDelete(row: Shift, ctx: HookContext): Promise<void> {
  const [total] = await ctx.db.select({ n: count() }).from(signups).where(eq(signups.shiftId, row.id));
  if (Number(total?.n ?? 0) > 0) {
    throw new HttpError(409, "A shift with sign-ups can't be removed: cancel it instead");
  }
}

/**
 * The effect of the transition POST /shifts/:id/cancel (open -> cancelled): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function cancel(row: Shift, _before: Shift, _body: unknown, ctx: HookContext): Promise<Shift> {
  // Cancelling the shift cancels every sign-up on it; no spot is held any more.
  await ctx.db
    .update(signups)
    .set({ status: "cancelled" })
    .where(and(eq(signups.shiftId, row.id), eq(signups.status, "confirmed")));
  const [updated] = await ctx.db
    .update(shifts)
    .set({ spotsLeft: row.cap })
    .where(eq(shifts.id, row.id))
    .returning();
  return updated ?? row;
}
