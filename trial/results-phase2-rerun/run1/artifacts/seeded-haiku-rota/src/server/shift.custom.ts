// Hand-written rules for Shift: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
import { and, eq } from "drizzle-orm";
import type { Shift } from "../db/shift-schema.ts";
import { shifts } from "../db/shift-schema.ts";
import { signups } from "../db/signup-schema.ts";
import type { CreateShift, UpdateShift } from "../shared/shift.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

const MAX_SHIFT_MS = 12 * 60 * 60 * 1000;

function ms(v: unknown): number {
  return new Date(v as string).getTime();
}

/** A shift runs after it starts and for at most 12 hours. */
function checkTimes(startsAt: unknown, endsAt: unknown, checkPast: boolean): void {
  const start = ms(startsAt);
  const end = ms(endsAt);
  if (checkPast && start < Date.now()) throw new HttpError(400, "A new shift can't start in the past");
  if (end <= start) throw new HttpError(400, "Ends at must be after starts at");
  if (end - start > MAX_SHIFT_MS) throw new HttpError(400, "A shift can be at most 12 hours long");
}

/**
 * Runs on POST /shifts after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateShift, _ctx: HookContext): Promise<CreateShift> {
  checkTimes(input.startsAt, input.endsAt, true);
  return input;
}

/**
 * Runs on PATCH /shifts/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: Shift, change: Change<UpdateShift>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const input = change.input;

  if (row.status === "cancelled") throw new HttpError(409, "A cancelled shift can't be changed");

  const timesChanged =
    (input.startsAt !== undefined && ms(input.startsAt) !== ms(row.startsAt)) ||
    (input.endsAt !== undefined && ms(input.endsAt) !== ms(row.endsAt));
  if (timesChanged && row.filled > 0) {
    throw new HttpError(409, "The times can't change once someone has signed up");
  }
  checkTimes(input.startsAt ?? row.startsAt, input.endsAt ?? row.endsAt, false);

  if (input.cap !== undefined) {
    if (input.cap < row.filled) {
      throw new HttpError(409, "The shift can't take fewer people than have signed up");
    }
    // spots left is kept in step with the cap; the row's own update does not touch it.
    await ctx.db.update(shifts).set({ spotsLeft: input.cap - row.filled }).where(eq(shifts.id, row.id));
  }
}

/**
 * The effect of the transition POST /shifts/:id/cancel (open -> cancelled): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function cancel(row: Shift, _before: Shift, _body: unknown, ctx: HookContext): Promise<Shift> {
  // Every sign-up on the shift is cancelled, so none of them holds a spot any more.
  await ctx.db
    .update(signups)
    .set({ status: "cancelled" })
    .where(and(eq(signups.shiftId, row.id), eq(signups.status, "confirmed")));
  const [updated] = await ctx.db
    .update(shifts)
    .set({ filled: 0, spotsLeft: row.cap })
    .where(eq(shifts.id, row.id))
    .returning();
  if (!updated) throw new Error(`shift ${row.id} is missing after its cancel`);
  return updated;
}
