// Hand-written rules for Shift: the hooks the generated router calls and the handlers of its custom actions.
// A thrown HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: filled, spotsLeft.
import { and, eq } from "drizzle-orm";
import { shifts, type Shift } from "../db/shift-schema.ts";
import { signups } from "../db/signup-schema.ts";
import type { CreateShift, UpdateShift } from "../shared/shift.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";
import { confirmedCount } from "./signup.custom.ts";

const HOUR = 3_600_000;
const ms = (v: unknown): number => new Date(v as string | Date).getTime();

function checkTimes(startsAt: unknown, endsAt: unknown): void {
  const s = ms(startsAt);
  const e = ms(endsAt);
  if (!(e > s)) throw new HttpError(400, "Ends at must be after starts at");
  if (e - s > 12 * HOUR) throw new HttpError(400, "A shift can be at most 12 hours long");
}

/** A new shift ends after it starts, lasts at most 12 hours and does not start in the past; all its spots are free. */
export async function beforeCreate(input: CreateShift, _ctx: HookContext): Promise<CreateShift> {
  checkTimes(input.startsAt, input.endsAt);
  if (ms(input.startsAt) < Date.now()) throw new HttpError(400, "A shift can't start in the past");
  return { ...input, filled: 0, spotsLeft: input.cap } as CreateShift;
}

/**
 * A cancelled shift is kept as it is. Times stay valid; once someone has signed up they cannot change, and the shift
 * cannot take fewer people than have signed up. A new cap updates the spots left.
 */
export async function beforeUpdate(row: Shift, change: Change<UpdateShift>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  if (row.status === "cancelled") throw new HttpError(409, "A cancelled shift can't be changed");
  const input = change.input;
  const startsAt = input.startsAt ?? row.startsAt;
  const endsAt = input.endsAt ?? row.endsAt;
  checkTimes(startsAt, endsAt);

  const n = await confirmedCount(ctx.db, row.id);
  const timesChanged =
    (input.startsAt !== undefined && ms(input.startsAt) !== ms(row.startsAt)) ||
    (input.endsAt !== undefined && ms(input.endsAt) !== ms(row.endsAt));
  if (n > 0 && timesChanged) throw new HttpError(409, "A shift's times can't change once someone has signed up");

  const cap = input.cap ?? row.cap;
  if (cap < n) throw new HttpError(409, `This shift already has ${n} people signed up; it can't take fewer`);
  await ctx.db.update(shifts).set({ filled: n, spotsLeft: cap - n }).where(eq(shifts.id, row.id));
}

/** Cancelling a shift cancels every sign-up on it. */
export async function cancel(row: Shift, _before: Shift, _body: unknown, ctx: HookContext): Promise<Shift> {
  await ctx.db
    .update(signups)
    .set({ status: "cancelled" })
    .where(and(eq(signups.shiftId, row.id), eq(signups.status, "confirmed")));
  const [moved] = await ctx.db
    .update(shifts)
    .set({ filled: 0, spotsLeft: row.cap })
    .where(eq(shifts.id, row.id))
    .returning();
  return moved ?? row;
}
