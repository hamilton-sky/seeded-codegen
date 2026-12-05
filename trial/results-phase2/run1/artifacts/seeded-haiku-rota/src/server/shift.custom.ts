// Hand-written rules for Shift: the hooks the generated router calls and the handlers of its custom actions.
// A thrown HttpError(status, message) answers that status with {"error": message}.
// Rules here: a shift runs 0 to 12 hours and does not start in the past; its times are fixed once someone has
// signed up; its cap may not fall below the sign-ups; spotsLeft follows cap and filled; a cancelled shift is kept
// as it is; cancelling a shift cancels every sign-up on it.
import { eq } from "drizzle-orm";
import { shifts, type Shift } from "../db/shift-schema.ts";
import { signups } from "../db/signup-schema.ts";
import type { CreateShift, UpdateShift } from "../shared/shift.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

const MAX_SHIFT_MS = 12 * 60 * 60 * 1000;

/** Milliseconds of a submitted or stored time (ISO text from the API, a Date or text from the database). */
function ms(value: string | Date): number {
  return new Date(value).getTime();
}

/** A shift ends after it starts and lasts at most 12 hours. */
function checkSpan(startsAt: string | Date, endsAt: string | Date): void {
  const span = ms(endsAt) - ms(startsAt);
  if (!(span > 0)) throw new HttpError(400, "A shift must end after it starts");
  if (span > MAX_SHIFT_MS) throw new HttpError(400, "A shift can be at most 12 hours long");
}

/**
 * Runs on POST /shifts after the body validated, before the insert. A new shift may not start in the past, and it
 * starts with every spot free.
 */
export async function beforeCreate(input: CreateShift, _ctx: HookContext): Promise<CreateShift> {
  checkSpan(input.startsAt, input.endsAt);
  if (ms(input.startsAt) < Date.now()) throw new HttpError(400, "A new shift can't start in the past");
  return { ...input, filled: 0, spotsLeft: input.cap } as CreateShift;
}

/**
 * Runs on PATCH /shifts/:id before anything is written. A cancelled shift is kept as it is. Once someone has signed
 * up, the times can't change. The cap can't go below the sign-ups, and when it changes spotsLeft is set with it.
 */
export async function beforeUpdate(row: Shift, change: Change<UpdateShift>, ctx: HookContext): Promise<void> {
  if (row.status === "cancelled") throw new HttpError(409, "A cancelled shift can't be changed");
  if (change.op === "counter") return;
  const input = change.input;
  const startsAt = input.startsAt ?? row.startsAt;
  const endsAt = input.endsAt ?? row.endsAt;
  const timesChanged =
    (input.startsAt !== undefined && ms(input.startsAt) !== ms(row.startsAt)) ||
    (input.endsAt !== undefined && ms(input.endsAt) !== ms(row.endsAt));
  if (timesChanged && row.filled > 0) {
    throw new HttpError(409, "The times of a shift can't change once someone has signed up");
  }
  checkSpan(startsAt, endsAt);
  const cap = input.cap ?? row.cap;
  if (cap < row.filled) {
    throw new HttpError(409, `A shift can't take fewer people (${row.filled}) than have signed up`);
  }
  if (input.cap !== undefined && input.cap !== row.cap) {
    await ctx.db.update(shifts).set({ spotsLeft: cap - row.filled }).where(eq(shifts.id, row.id));
  }
}

/**
 * The effect of the transition POST /shifts/:id/cancel: every sign-up on the shift is cancelled, so every spot is free
 * again. Runs in the same transaction as the move.
 */
export async function cancel(row: Shift, _before: Shift, _body: unknown, ctx: HookContext): Promise<Shift> {
  await ctx.db
    .update(signups)
    .set({ status: "cancelled" })
    .where(eq(signups.shiftId, row.id));
  const [updated] = await ctx.db
    .update(shifts)
    .set({ filled: 0, spotsLeft: row.cap })
    .where(eq(shifts.id, row.id))
    .returning();
  if (!updated) throw new HttpError(404, "Shift not found");
  return updated;
}
