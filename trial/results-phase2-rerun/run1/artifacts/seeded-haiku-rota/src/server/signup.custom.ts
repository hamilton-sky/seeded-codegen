// Hand-written rules for Signup: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
import { and, eq, ne } from "drizzle-orm";
import { shifts } from "../db/shift-schema.ts";
import { type Signup, signups } from "../db/signup-schema.ts";
import { volunteers } from "../db/volunteer-schema.ts";
import type { CreateSignup } from "../shared/signup.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

function ms(v: unknown): number {
  return new Date(v as string).getTime();
}

/** Keeps the shift's `filled` and `spotsLeft` equal to its confirmed sign-ups. */
async function recountShift(shiftId: string, ctx: HookContext): Promise<void> {
  const [shift] = await ctx.db.select().from(shifts).where(eq(shifts.id, shiftId));
  if (!shift) return;
  const confirmed = await ctx.db
    .select({ id: signups.id })
    .from(signups)
    .where(and(eq(signups.shiftId, shiftId), eq(signups.status, "confirmed")));
  const filled = confirmed.length;
  await ctx.db.update(shifts).set({ filled, spotsLeft: shift.cap - filled }).where(eq(shifts.id, shiftId));
}

/**
 * Runs on POST /signups after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateSignup, ctx: HookContext): Promise<CreateSignup> {
  const [target] = await ctx.db.select().from(shifts).where(eq(shifts.id, input.shiftId));
  if (!target) throw new HttpError(400, "Choose an existing shift");
  const [volunteer] = await ctx.db
    .select({ id: volunteers.id })
    .from(volunteers)
    .where(eq(volunteers.id, input.volunteerId));
  if (!volunteer) throw new HttpError(400, "Choose an existing volunteer");

  // Nobody works two shifts that overlap; one may start the minute the other ends.
  const others = await ctx.db
    .select({ startsAt: shifts.startsAt, endsAt: shifts.endsAt })
    .from(signups)
    .innerJoin(shifts, eq(signups.shiftId, shifts.id))
    .where(
      and(
        eq(signups.volunteerId, input.volunteerId),
        eq(signups.status, "confirmed"),
        ne(shifts.id, input.shiftId),
      ),
    );
  const start = ms(target.startsAt);
  const end = ms(target.endsAt);
  for (const other of others) {
    if (start < ms(other.endsAt) && ms(other.startsAt) < end) {
      throw new HttpError(409, "This volunteer already works a shift that overlaps this one");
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
  await recountShift(row.shiftId, ctx);
}

/**
 * The effect of the transition POST /signups/:id/cancel (confirmed -> cancelled): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function cancel(row: Signup, _before: Signup, _body: unknown, ctx: HookContext): Promise<Signup> {
  await recountShift(row.shiftId, ctx);
  return row;
}
