// Hand-written rules for Shift: the hooks the generated router calls and the handlers of its custom actions.
// hookSets: filled, spotsLeft. filled is the number of confirmed sign-ups, spotsLeft is cap - filled.
import { and, eq, sql } from "drizzle-orm";
import { shifts, type Shift } from "../db/shift-schema.ts";
import { signups } from "../db/signup-schema.ts";
import type { CreateShift, UpdateShift } from "../shared/shift.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext, Tx } from "./hooks.ts";

const MAX_HOURS = 12;

function ms(v: unknown): number {
  return v instanceof Date ? v.getTime() : new Date(String(v)).getTime();
}

function checkLength(startsAt: unknown, endsAt: unknown): void {
  if (ms(endsAt) - ms(startsAt) > MAX_HOURS * 3600_000) {
    throw new HttpError(400, `A shift can be at most ${MAX_HOURS} hours long`);
  }
}

/** The number of confirmed sign-ups on a shift. */
async function confirmedCount(db: Tx, shiftId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(signups)
    .where(and(eq(signups.shiftId, shiftId), eq(signups.status, "confirmed")));
  return Number(r?.n ?? 0);
}

/** Sets filled and spotsLeft of a shift from its confirmed sign-ups; answers the stored row. */
async function settleShift(db: Tx, shiftId: string): Promise<Shift | undefined> {
  const n = await confirmedCount(db, shiftId);
  const [row] = await db
    .update(shifts)
    .set({ filled: n, spotsLeft: sql`greatest(${shifts.cap} - ${n}, 0)` })
    .where(eq(shifts.id, shiftId))
    .returning();
  return row;
}

/** POST /shifts: a new shift can't start in the past, lasts at most 12 hours, and starts with every spot free. */
export async function beforeCreate(input: CreateShift, _ctx: HookContext): Promise<CreateShift> {
  if (ms(input.startsAt) < Date.now()) throw new HttpError(400, "A new shift can't start in the past");
  checkLength(input.startsAt, input.endsAt);
  return { ...input, filled: 0, spotsLeft: input.cap } as CreateShift;
}

/**
 * PATCH /shifts/:id: a cancelled shift is kept as it is; once someone signed up the times can't change and the
 * shift can't take fewer people than have signed up; the length stays within 12 hours. Keeps spotsLeft in step with cap.
 */
export async function beforeUpdate(row: Shift, change: Change<UpdateShift>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const input = change.input;
  if (row.status === "cancelled") throw new HttpError(409, "A cancelled shift can't be changed");
  const startsAt = input.startsAt ?? row.startsAt;
  const endsAt = input.endsAt ?? row.endsAt;
  checkLength(startsAt, endsAt);
  const n = await confirmedCount(ctx.db, row.id);
  if (n > 0) {
    const timesChanged =
      (input.startsAt !== undefined && ms(input.startsAt) !== ms(row.startsAt)) ||
      (input.endsAt !== undefined && ms(input.endsAt) !== ms(row.endsAt));
    if (timesChanged) throw new HttpError(409, "The times of a shift can't change once someone has signed up");
  }
  const cap = input.cap ?? row.cap;
  if (cap < n) {
    throw new HttpError(409, `This shift can't take fewer than the ${n} people who have signed up`);
  }
  await ctx.db.update(shifts).set({ filled: n, spotsLeft: cap - n }).where(eq(shifts.id, row.id));
}

/** POST /shifts/:id/cancel: cancels every confirmed sign-up on the shift and frees its spots. */
export async function cancel(row: Shift, _before: Shift, _body: unknown, ctx: HookContext): Promise<Shift> {
  await ctx.db
    .update(signups)
    .set({ status: "cancelled" })
    .where(and(eq(signups.shiftId, row.id), eq(signups.status, "confirmed")));
  return (await settleShift(ctx.db, row.id)) ?? row;
}
