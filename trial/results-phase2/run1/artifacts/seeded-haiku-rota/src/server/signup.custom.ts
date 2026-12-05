// Hand-written rules for Signup: the hooks the generated router calls and the handlers of its custom actions.
// A thrown HttpError(status, message) answers that status with {"error": message}.
// Rules here: a volunteer may not hold two overlapping shifts; a sign-up takes a spot (filled and spotsLeft of its
// shift follow it), gets a readable name, and gives the spot back when cancelled.
import { and, eq } from "drizzle-orm";
import { shifts } from "../db/shift-schema.ts";
import { signups, type Signup } from "../db/signup-schema.ts";
import { volunteers } from "../db/volunteer-schema.ts";
import type { CreateSignup } from "../shared/signup.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/** Milliseconds of a stored time (ISO text or a Date). */
function ms(value: string | Date): number {
  return new Date(value).getTime();
}

/**
 * Runs on POST /signups after the body validated, before the insert. The shift and the volunteer must exist, and the
 * volunteer may not already hold a confirmed sign-up on a shift that overlaps this one (one may start the minute the
 * other ends).
 */
export async function beforeCreate(input: CreateSignup, ctx: HookContext): Promise<CreateSignup> {
  const [shift] = await ctx.db.select().from(shifts).where(eq(shifts.id, input.shiftId));
  if (!shift) throw new HttpError(400, "Choose a shift that exists");
  const [volunteer] = await ctx.db.select().from(volunteers).where(eq(volunteers.id, input.volunteerId));
  if (!volunteer) throw new HttpError(400, "Choose a volunteer that exists");

  const booked = await ctx.db
    .select({
      shiftId: signups.shiftId,
      title: shifts.title,
      startsAt: shifts.startsAt,
      endsAt: shifts.endsAt,
    })
    .from(signups)
    .innerJoin(shifts, eq(signups.shiftId, shifts.id))
    .where(and(eq(signups.volunteerId, input.volunteerId), eq(signups.status, "confirmed")));
  const clash = booked.find(
    (b) => b.shiftId !== shift.id && ms(b.startsAt) < ms(shift.endsAt) && ms(b.endsAt) > ms(shift.startsAt),
  );
  if (clash) {
    throw new HttpError(409, `This volunteer is already on ${clash.title}, which overlaps this shift`);
  }
  return input;
}

/**
 * Runs on POST /signups after the insert, in the same transaction. The sign-up takes a spot on its shift and gets a
 * readable name: the volunteer and the shift.
 */
export async function afterCreate(row: Signup, ctx: HookContext): Promise<void> {
  const [shift] = await ctx.db.select().from(shifts).where(eq(shifts.id, row.shiftId));
  const [volunteer] = await ctx.db.select().from(volunteers).where(eq(volunteers.id, row.volunteerId));
  if (!shift || !volunteer) throw new HttpError(400, "Choose a shift and a volunteer that exist");
  const filled = shift.filled + 1;
  await ctx.db
    .update(shifts)
    .set({ filled, spotsLeft: shift.cap - filled })
    .where(eq(shifts.id, shift.id));
  await ctx.db
    .update(signups)
    .set({ name: `${volunteer.fullName} · ${shift.title}` })
    .where(eq(signups.id, row.id));
}

/**
 * The effect of the transition POST /signups/:id/cancel: the spot is free again on its shift.
 */
export async function cancel(row: Signup, _before: Signup, _body: unknown, ctx: HookContext): Promise<Signup> {
  const [shift] = await ctx.db.select().from(shifts).where(eq(shifts.id, row.shiftId));
  if (!shift) throw new HttpError(400, "Choose a shift that exists");
  const filled = Math.max(0, shift.filled - 1);
  await ctx.db
    .update(shifts)
    .set({ filled, spotsLeft: shift.cap - filled })
    .where(eq(shifts.id, shift.id));
  return row;
}
