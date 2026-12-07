// Hand-written rules for Signup: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: shiftTitle. The generated tests assert these fields for presence and type only.
import { and, count, eq } from "drizzle-orm";
import { shifts } from "../db/shift-schema.ts";
import { signups, type Signup } from "../db/signup-schema.ts";
import { volunteers } from "../db/volunteer-schema.ts";
import type { CreateSignup } from "../shared/signup.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

function ms(value: unknown): number {
  return new Date(String(value)).getTime();
}

/** Keeps the shift's spotsLeft equal to its cap less its confirmed sign-ups. */
async function refreshSpots(shiftId: string, ctx: HookContext): Promise<void> {
  const [shift] = await ctx.db.select().from(shifts).where(eq(shifts.id, shiftId));
  if (!shift) return;
  const [c] = await ctx.db
    .select({ n: count() })
    .from(signups)
    .where(and(eq(signups.shiftId, shiftId), eq(signups.status, "confirmed")));
  await ctx.db
    .update(shifts)
    .set({ spotsLeft: shift.cap - Number(c?.n ?? 0) })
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

  const [volunteer] = await ctx.db
    .select({ id: volunteers.id })
    .from(volunteers)
    .where(eq(volunteers.id, input.volunteerId));
  if (!volunteer) throw new HttpError(400, "Choose a volunteer that exists");

  if (shift.status !== "open") throw new HttpError(409, "This shift is cancelled");

  const [dup] = await ctx.db
    .select({ id: signups.id })
    .from(signups)
    .where(
      and(
        eq(signups.shiftId, input.shiftId),
        eq(signups.volunteerId, input.volunteerId),
        eq(signups.status, "confirmed"),
      ),
    );
  if (dup) throw new HttpError(409, "This volunteer is already signed up for this shift");

  const [c] = await ctx.db
    .select({ n: count() })
    .from(signups)
    .where(and(eq(signups.shiftId, input.shiftId), eq(signups.status, "confirmed")));
  if (Number(c?.n ?? 0) >= shift.cap) throw new HttpError(409, "This shift is full");

  // No two shifts a volunteer works may overlap; back to back (one starts as the other ends) is fine.
  const start = ms(shift.startsAt);
  const end = ms(shift.endsAt);
  const held = await ctx.db
    .select({ startsAt: shifts.startsAt, endsAt: shifts.endsAt })
    .from(signups)
    .innerJoin(shifts, eq(signups.shiftId, shifts.id))
    .where(and(eq(signups.volunteerId, input.volunteerId), eq(signups.status, "confirmed")));
  for (const h of held) {
    if (ms(h.startsAt) < end && ms(h.endsAt) > start) {
      throw new HttpError(409, "This volunteer is already signed up for a shift that overlaps this one");
    }
  }

  // shiftTitle is server-set: copied from the shift here.
  return { ...input, shiftTitle: shift.title } as CreateSignup;
}

/**
 * Runs on POST /signups after the insert, with the stored row. For follow-up work, such as settling a field
 * only the server sets: the response is the row as stored after this hook, read again. An error thrown here
 * answers the request with it and undoes the insert: the hook and the insert run in one transaction (ctx.db).
 */
export async function afterCreate(row: Signup, ctx: HookContext): Promise<void> {
  await refreshSpots(row.shiftId, ctx);
}

/**
 * The effect of the transition POST /signups/:id/cancel (confirmed -> cancelled): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function cancel(row: Signup, _before: Signup, _body: unknown, ctx: HookContext): Promise<Signup> {
  await refreshSpots(row.shiftId, ctx);
  return row;
}
