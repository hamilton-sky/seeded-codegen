// Hand-written rules for Signup: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
import { and, eq, sql } from 'drizzle-orm';
import { shifts } from '../db/shift-schema.ts';
import { signups, type Signup } from '../db/signup-schema.ts';
import { volunteers } from '../db/volunteer-schema.ts';
import type { CreateSignup } from '../shared/signup.ts';
import { HttpError } from './http.ts';
import type { HookContext } from './hooks.ts';

/** A stored or sent time as milliseconds since the epoch. */
function ms(value: unknown): number {
  return new Date(value as string).getTime();
}

/**
 * Runs on POST /signups after the body validated, before the insert. The volunteer may not already work a confirmed
 * shift that overlaps this one (one may start the minute the other ends). The row is titled by who and where.
 */
export async function beforeCreate(input: CreateSignup, ctx: HookContext): Promise<CreateSignup> {
  const [shift] = await ctx.db.select().from(shifts).where(eq(shifts.id, input.shiftId));
  if (!shift) throw new HttpError(400, 'No shift has this id');
  const [volunteer] = await ctx.db.select().from(volunteers).where(eq(volunteers.id, input.volunteerId));
  if (!volunteer) throw new HttpError(400, 'No volunteer has this id');

  const booked = await ctx.db
    .select({ startsAt: shifts.startsAt, endsAt: shifts.endsAt })
    .from(signups)
    .innerJoin(shifts, eq(signups.shiftId, shifts.id))
    .where(and(eq(signups.volunteerId, input.volunteerId), eq(signups.status, 'confirmed')));
  const start = ms(shift.startsAt);
  const end = ms(shift.endsAt);
  for (const other of booked) {
    if (ms(other.startsAt) < end && ms(other.endsAt) > start) {
      throw new HttpError(409, 'This volunteer already works a shift that overlaps this one');
    }
  }

  const out = { ...input, title: `${volunteer.fullName} on ${shift.title}` };
  return out;
}

/**
 * Runs on POST /signups after the insert, in the same transaction: the shift takes one more person and one fewer spot.
 */
export async function afterCreate(row: Signup, ctx: HookContext): Promise<void> {
  await ctx.db
    .update(shifts)
    .set({ filled: sql`${shifts.filled} + 1`, spotsLeft: sql`${shifts.spotsLeft} - 1` })
    .where(eq(shifts.id, row.shiftId));
}

/**
 * The effect of POST /signups/:id/cancel (confirmed -> cancelled): the shift gets its spot back.
 */
export async function cancel(row: Signup, _before: Signup, _body: unknown, ctx: HookContext): Promise<Signup> {
  await ctx.db
    .update(shifts)
    .set({ filled: sql`${shifts.filled} - 1`, spotsLeft: sql`${shifts.spotsLeft} + 1` })
    .where(eq(shifts.id, row.shiftId));
  return row;
}
