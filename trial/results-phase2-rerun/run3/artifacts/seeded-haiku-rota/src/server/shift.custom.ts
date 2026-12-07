// Hand-written rules for Shift: the hooks the generated router calls and the handlers of its custom actions.
import { eq } from "drizzle-orm";
import type { Shift } from "../db/shift-schema.ts";
import { shifts } from "../db/shift-schema.ts";
import { signups } from "../db/signup-schema.ts";
import type { CreateShift, UpdateShift } from "../shared/shift.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

const MAX_SHIFT_MS = 12 * 60 * 60 * 1000;

function millis(value: string): number {
  return new Date(value).getTime();
}

/** A shift ends after it starts and lasts at most 12 hours. */
function checkTimes(startsAt: string, endsAt: string): void {
  const start = millis(startsAt);
  const end = millis(endsAt);
  if (!(end > start)) throw new HttpError(400, "Ends must be after starts");
  if (end - start > MAX_SHIFT_MS) throw new HttpError(400, "A shift can be at most 12 hours long");
}

/** Runs on POST /shifts: no shift may start in the past; a new shift has nobody signed up yet. */
export async function beforeCreate(input: CreateShift, _ctx: HookContext): Promise<CreateShift> {
  checkTimes(input.startsAt, input.endsAt);
  if (millis(input.startsAt) < Date.now()) throw new HttpError(400, "Starts can't be in the past");
  return { ...input, filled: 0, spotsLeft: input.cap } as unknown as CreateShift;
}

/**
 * Runs on PATCH /shifts/:id. A cancelled shift is kept as it is. Once someone has signed up, the times can't change,
 * and the cap can't go below the number signed up; spotsLeft follows the cap.
 */
export async function beforeUpdate(row: Shift, change: Change<UpdateShift>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  if (row.status === "cancelled") throw new HttpError(409, "A cancelled shift is kept as it is");

  const input = change.input;
  const startsAt = input.startsAt ?? row.startsAt;
  const endsAt = input.endsAt ?? row.endsAt;
  checkTimes(startsAt, endsAt);

  const timeChanged =
    (input.startsAt !== undefined && millis(input.startsAt) !== millis(row.startsAt)) ||
    (input.endsAt !== undefined && millis(input.endsAt) !== millis(row.endsAt));
  if (row.filled > 0 && timeChanged) throw new HttpError(409, "The times can't change once someone has signed up");

  const cap = input.cap ?? row.cap;
  if (cap < row.filled) throw new HttpError(409, "The shift can't take fewer people than have signed up");
  if (input.cap !== undefined) {
    await ctx.db.update(shifts).set({ spotsLeft: cap - row.filled }).where(eq(shifts.id, row.id));
  }
}

/**
 * The effect of POST /shifts/:id/cancel: every sign-up on the shift is cancelled, so nobody is left counted on it.
 */
export async function cancel(row: Shift, _before: Shift, _body: unknown, ctx: HookContext): Promise<Shift> {
  await ctx.db
    .update(signups)
    .set({ status: "cancelled" })
    .where(eq(signups.shiftId, row.id));
  const [moved] = await ctx.db
    .update(shifts)
    .set({ filled: 0, spotsLeft: row.cap })
    .where(eq(shifts.id, row.id))
    .returning();
  if (!moved) throw new HttpError(404, "Unknown shift");
  return moved;
}
