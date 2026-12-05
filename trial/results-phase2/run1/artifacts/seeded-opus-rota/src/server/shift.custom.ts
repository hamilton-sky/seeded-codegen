// Hand-written rules for Shift: the hooks the generated router calls and the handlers of its custom actions.
// hookSets: filled, spotsLeft.
import { and, eq } from "drizzle-orm";
import { shifts, type Shift } from "../db/shift-schema.ts";
import { signups } from "../db/signup-schema.ts";
import type { CreateShift, UpdateShift } from "../shared/shift.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext, Tx } from "./hooks.ts";

const MAX_MS = 12 * 60 * 60 * 1000;

function ms(v: unknown): number {
  return new Date(v as string).getTime();
}

function checkTimes(startsAt: unknown, endsAt: unknown): void {
  const s = ms(startsAt);
  const e = ms(endsAt);
  if (!(e > s)) throw new HttpError(400, "Ends at must be after starts at");
  if (e - s > MAX_MS) throw new HttpError(400, "A shift can be at most 12 hours long");
}

/** The number of confirmed sign-ups on a shift. */
export async function confirmedCount(shiftId: string, tx: Tx): Promise<number> {
  const rows = await tx
    .select({ id: signups.id })
    .from(signups)
    .where(and(eq(signups.shiftId, shiftId), eq(signups.status, "confirmed")));
  return rows.length;
}

/** Recounts a shift's confirmed sign-ups and stores filled and spotsLeft. */
export async function recount(shiftId: string, tx: Tx): Promise<Shift | undefined> {
  const [shift] = await tx.select().from(shifts).where(eq(shifts.id, shiftId));
  if (!shift) return undefined;
  const filled = await confirmedCount(shiftId, tx);
  const [updated] = await tx
    .update(shifts)
    .set({ filled, spotsLeft: Math.max(0, shift.cap - filled) })
    .where(eq(shifts.id, shiftId))
    .returning();
  return updated;
}

export async function beforeCreate(input: CreateShift, _ctx: HookContext): Promise<CreateShift> {
  checkTimes(input.startsAt, input.endsAt);
  if (ms(input.startsAt) < Date.now()) throw new HttpError(400, "A new shift can't start in the past");
  return { ...input, filled: 0, spotsLeft: input.cap } as CreateShift;
}

export async function beforeUpdate(row: Shift, change: Change<UpdateShift>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const input = change.input as Partial<{ title: string; startsAt: string; endsAt: string; cap: number }>;
  if (row.status === "cancelled") throw new HttpError(409, "A cancelled shift is kept as it is and can't be changed");
  const startsAt = input.startsAt ?? row.startsAt;
  const endsAt = input.endsAt ?? row.endsAt;
  const cap = input.cap ?? row.cap;
  const timesChanged =
    (input.startsAt !== undefined && ms(input.startsAt) !== ms(row.startsAt)) ||
    (input.endsAt !== undefined && ms(input.endsAt) !== ms(row.endsAt));
  checkTimes(startsAt, endsAt);
  const filled = await confirmedCount(row.id, ctx.db);
  if (timesChanged && filled > 0) throw new HttpError(409, "People have signed up, so this shift's times can't change");
  if (cap < filled) throw new HttpError(409, `This shift can't take fewer than the ${filled} people signed up`);
  await ctx.db.update(shifts).set({ filled, spotsLeft: cap - filled }).where(eq(shifts.id, row.id));
}

export async function cancel(row: Shift, _before: Shift, _body: unknown, ctx: HookContext): Promise<Shift> {
  await ctx.db
    .update(signups)
    .set({ status: "cancelled" })
    .where(and(eq(signups.shiftId, row.id), eq(signups.status, "confirmed")));
  return (await recount(row.id, ctx.db)) ?? row;
}
