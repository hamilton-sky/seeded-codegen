// Hand-written rules for Signup: the hooks the generated router calls and the handlers of its custom actions.
// A thrown HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { and, eq, sql } from "drizzle-orm";
import { signups, type Signup } from "../db/signup-schema.ts";
import { shifts } from "../db/shift-schema.ts";
import { volunteers } from "../db/volunteer-schema.ts";
import type { CreateSignup } from "../shared/signup.ts";
import { HttpError } from "./http.ts";
import type { HookContext, Tx } from "./hooks.ts";

const ms = (v: unknown): number => new Date(v as string | Date).getTime();

/** The number of confirmed sign-ups on a shift. */
export async function confirmedCount(tx: Tx, shiftId: string): Promise<number> {
  const [r] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(signups)
    .where(and(eq(signups.shiftId, shiftId), eq(signups.status, "confirmed")));
  return Number(r?.n ?? 0);
}

/** Sets a shift's filled and spotsLeft from its confirmed sign-ups. */
export async function recomputeShift(tx: Tx, shiftId: string): Promise<void> {
  const n = await confirmedCount(tx, shiftId);
  await tx
    .update(shifts)
    .set({ filled: n, spotsLeft: sql`${shifts.cap} - ${n}` })
    .where(eq(shifts.id, shiftId));
}

/** Refuses a sign-up for an unknown, cancelled or full shift, a second one on the same shift, or one that overlaps. */
export async function beforeCreate(input: CreateSignup, ctx: HookContext): Promise<CreateSignup> {
  const tx = ctx.db;
  const [shift] = await tx.select().from(shifts).where(eq(shifts.id, input.shiftId));
  if (!shift) throw new HttpError(400, "Choose a shift that exists");
  const [volunteer] = await tx.select({ id: volunteers.id }).from(volunteers).where(eq(volunteers.id, input.volunteerId));
  if (!volunteer) throw new HttpError(400, "Choose a volunteer who exists");
  if (shift.status !== "open") throw new HttpError(409, "This shift is cancelled");

  const [dup] = await tx
    .select({ id: signups.id })
    .from(signups)
    .where(and(eq(signups.shiftId, input.shiftId), eq(signups.volunteerId, input.volunteerId), eq(signups.status, "confirmed")));
  if (dup) throw new HttpError(409, "This volunteer is already signed up for this shift");

  const n = await confirmedCount(tx, input.shiftId);
  if (n >= shift.cap) throw new HttpError(409, "This shift is full");

  const start = ms(shift.startsAt);
  const end = ms(shift.endsAt);
  const others = await tx
    .select({ title: shifts.title, startsAt: shifts.startsAt, endsAt: shifts.endsAt })
    .from(signups)
    .innerJoin(shifts, eq(signups.shiftId, shifts.id))
    .where(and(eq(signups.volunteerId, input.volunteerId), eq(signups.status, "confirmed")));
  for (const o of others) {
    if (ms(o.startsAt) < end && start < ms(o.endsAt)) {
      throw new HttpError(409, `This volunteer is already on "${o.title}" at that time`);
    }
  }
  return input;
}

/** Counts the new sign-up on its shift. */
export async function afterCreate(row: Signup, ctx: HookContext): Promise<void> {
  await recomputeShift(ctx.db, row.shiftId);
}

/** A cancelled sign-up no longer counts: the spot is free again. */
export async function cancel(row: Signup, _before: Signup, _body: unknown, ctx: HookContext): Promise<Signup> {
  await recomputeShift(ctx.db, row.shiftId);
  return row;
}
