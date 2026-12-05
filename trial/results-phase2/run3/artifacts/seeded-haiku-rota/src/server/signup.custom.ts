// Hand-written rules for Signup: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
import { and, eq } from "drizzle-orm";
import { shifts } from "../db/shift-schema.ts";
import { signups, type Signup } from "../db/signup-schema.ts";
import { volunteers } from "../db/volunteer-schema.ts";
import type { CreateSignup } from "../shared/signup.ts";
import { HttpError } from "./http.ts";
import type { HookContext, Tx } from "./hooks.ts";

/** Keeps the shift's `filled` and `spotsLeft` equal to its confirmed sign-ups. */
async function syncShift(db: Tx, shiftId: string): Promise<void> {
  const [shift] = await db.select().from(shifts).where(eq(shifts.id, shiftId));
  if (!shift) return;
  const booked = await db
    .select({ id: signups.id })
    .from(signups)
    .where(and(eq(signups.shiftId, shiftId), eq(signups.status, "confirmed")));
  await db
    .update(shifts)
    .set({ filled: booked.length, spotsLeft: shift.cap - booked.length })
    .where(eq(shifts.id, shiftId));
}

/**
 * Runs on POST /signups after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateSignup, ctx: HookContext): Promise<CreateSignup> {
  const [shift] = await ctx.db.select().from(shifts).where(eq(shifts.id, input.shiftId));
  if (!shift) throw new HttpError(400, "Choose a shift that exists");
  if (shift.status !== "open") throw new HttpError(409, "This shift is cancelled");
  if (shift.filled >= shift.cap) throw new HttpError(409, "This shift is full");

  const [volunteer] = await ctx.db.select().from(volunteers).where(eq(volunteers.id, input.volunteerId));
  if (!volunteer) throw new HttpError(400, "Choose a volunteer that exists");

  // The volunteer's other sign-ups that still count.
  const mine = await ctx.db
    .select({ id: shifts.id, startsAt: shifts.startsAt, endsAt: shifts.endsAt })
    .from(signups)
    .innerJoin(shifts, eq(signups.shiftId, shifts.id))
    .where(and(eq(signups.volunteerId, input.volunteerId), eq(signups.status, "confirmed")));
  if (mine.some((m) => m.id === shift.id)) {
    throw new HttpError(409, "This volunteer is already signed up for this shift");
  }
  // Overlap: one may start the minute the other ends.
  const start = Date.parse(String(shift.startsAt));
  const end = Date.parse(String(shift.endsAt));
  for (const m of mine) {
    if (Date.parse(String(m.startsAt)) < end && start < Date.parse(String(m.endsAt))) {
      throw new HttpError(409, "This volunteer already has a shift that overlaps this one");
    }
  }
  return input;
}

/**
 * Runs on POST /signups after the insert, with the stored row. For follow-up work, such as settling a field
 * only the server sets: the response is the row as stored after this hook, read again. An error thrown here
 * answers the request with it and undoes the insert: the hook and the insert run in one transaction (ctx.db).
 */
export async function afterCreate(row: Signup, ctx: HookContext): Promise<void> {
  await syncShift(ctx.db, row.shiftId);
}

/**
 * The effect of the transition POST /signups/:id/cancel (confirmed -> cancelled): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function cancel(row: Signup, _before: Signup, _body: unknown, ctx: HookContext): Promise<Signup> {
  await syncShift(ctx.db, row.shiftId);
  return row;
}
