// Hand-written rules for Signup: the hooks the generated router calls and the handlers of its custom actions.
import { and, eq, sql } from "drizzle-orm";
import type { Signup } from "../db/signup-schema.ts";
import { signups } from "../db/signup-schema.ts";
import { shifts } from "../db/shift-schema.ts";
import { volunteers } from "../db/volunteer-schema.ts";
import type { CreateSignup } from "../shared/signup.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/** Moves a shift's signed-up count and the spots left by delta (+1 on a sign-up, -1 on a cancel). */
async function adjustFilled(ctx: HookContext, shiftId: string, delta: number): Promise<void> {
  await ctx.db
    .update(shifts)
    .set({
      filled: sql`${shifts.filled} + ${delta}`,
      spotsLeft: sql`${shifts.spotsLeft} - ${delta}`,
    })
    .where(eq(shifts.id, shiftId));
}

/**
 * Runs on POST /signups before the insert: the shift and volunteer must exist, the shift must be open, and the
 * volunteer may not already hold a confirmed sign-up on a shift that overlaps this one (or this one again).
 * A shift that starts the minute another ends does not overlap it.
 */
export async function beforeCreate(input: CreateSignup, ctx: HookContext): Promise<CreateSignup> {
  const [shift] = await ctx.db.select().from(shifts).where(eq(shifts.id, input.shiftId));
  if (!shift) throw new HttpError(400, "Unknown shift");
  const [volunteer] = await ctx.db.select().from(volunteers).where(eq(volunteers.id, input.volunteerId));
  if (!volunteer) throw new HttpError(400, "Unknown volunteer");

  if (shift.status !== "open") throw new HttpError(409, "This shift is cancelled");
  if (shift.spotsLeft <= 0) throw new HttpError(409, "This shift is full");

  const held = await ctx.db
    .select({ shiftId: signups.shiftId, startsAt: shifts.startsAt, endsAt: shifts.endsAt })
    .from(signups)
    .innerJoin(shifts, eq(signups.shiftId, shifts.id))
    .where(and(eq(signups.volunteerId, input.volunteerId), eq(signups.status, "confirmed")));

  if (held.some((h) => h.shiftId === input.shiftId)) {
    throw new HttpError(409, "This volunteer is already signed up for this shift");
  }
  const start = new Date(shift.startsAt).getTime();
  const end = new Date(shift.endsAt).getTime();
  for (const h of held) {
    if (new Date(h.startsAt).getTime() < end && start < new Date(h.endsAt).getTime()) {
      throw new HttpError(409, "This volunteer already works a shift that overlaps this one");
    }
  }
  return input;
}

/** Runs after the insert: the sign-up takes a spot on its shift. */
export async function afterCreate(row: Signup, ctx: HookContext): Promise<void> {
  await adjustFilled(ctx, row.shiftId, 1);
}

/** The effect of POST /signups/:id/cancel: the spot is free again. */
export async function cancel(row: Signup, _before: Signup, _body: unknown, ctx: HookContext): Promise<Signup> {
  await adjustFilled(ctx, row.shiftId, -1);
  return row;
}
