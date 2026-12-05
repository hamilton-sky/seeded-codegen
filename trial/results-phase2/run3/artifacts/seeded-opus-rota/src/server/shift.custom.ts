// Hand-written rules for Shift: the hooks the generated router calls and the handlers of its custom actions.
// A thrown HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: spotsLeft. spotsLeft is kept equal to cap minus the confirmed sign-ups.
import { and, eq } from "drizzle-orm";
import { shifts, type Shift } from "../db/shift-schema.ts";
import { signups } from "../db/signup-schema.ts";
import type { CreateShift, UpdateShift } from "../shared/shift.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext, Tx } from "./hooks.ts";

const TWELVE_HOURS = 12 * 60 * 60 * 1000;

function ms(v: unknown): number {
  return new Date(v as string | Date).getTime();
}

/** Confirmed sign-ups on a shift. */
export async function confirmedCount(db: Tx, shiftId: string): Promise<number> {
  const rows = await db
    .select({ id: signups.id })
    .from(signups)
    .where(and(eq(signups.shiftId, shiftId), eq(signups.status, "confirmed")));
  return rows.length;
}

/** Sets the shift's spotsLeft to its cap minus its confirmed sign-ups. */
export async function settleSpotsLeft(db: Tx, shiftId: string): Promise<void> {
  const [shift] = await db.select().from(shifts).where(eq(shifts.id, shiftId));
  if (!shift) return;
  const filled = await confirmedCount(db, shiftId);
  await db.update(shifts).set({ spotsLeft: Math.max(0, shift.cap - filled) }).where(eq(shifts.id, shiftId));
}

function checkLength(startsAt: unknown, endsAt: unknown): void {
  const len = ms(endsAt) - ms(startsAt);
  if (len > TWELVE_HOURS) throw new HttpError(400, "A shift can be at most 12 hours long");
}

export async function beforeCreate(input: CreateShift, _ctx: HookContext): Promise<CreateShift> {
  if (ms(input.startsAt) < Date.now()) throw new HttpError(400, "A new shift can't start in the past");
  checkLength(input.startsAt, input.endsAt);
  return { ...input, spotsLeft: input.cap } as CreateShift;
}

export async function beforeUpdate(row: Shift, change: Change<UpdateShift>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  if (row.status === "cancelled") throw new HttpError(409, "A cancelled shift can't be changed");
  const input = change.input;
  const startsAt = input.startsAt ?? row.startsAt;
  const endsAt = input.endsAt ?? row.endsAt;
  checkLength(startsAt, endsAt);
  const filled = await confirmedCount(ctx.db, row.id);
  const timesChange =
    (input.startsAt !== undefined && ms(input.startsAt) !== ms(row.startsAt)) ||
    (input.endsAt !== undefined && ms(input.endsAt) !== ms(row.endsAt));
  if (timesChange && filled > 0) throw new HttpError(409, "People have signed up, so this shift's times can't change");
  if (input.cap !== undefined) {
    if (input.cap < filled) throw new HttpError(409, `This shift can't take fewer than the ${filled} people signed up`);
    await ctx.db.update(shifts).set({ spotsLeft: input.cap - filled }).where(eq(shifts.id, row.id));
  }
}

/** Cancelling a shift cancels every confirmed sign-up on it. */
export async function cancel(row: Shift, _before: Shift, _body: unknown, ctx: HookContext): Promise<Shift> {
  await ctx.db
    .update(signups)
    .set({ status: "cancelled" })
    .where(and(eq(signups.shiftId, row.id), eq(signups.status, "confirmed")));
  const [moved] = await ctx.db.update(shifts).set({ spotsLeft: row.cap }).where(eq(shifts.id, row.id)).returning();
  return moved ?? row;
}
