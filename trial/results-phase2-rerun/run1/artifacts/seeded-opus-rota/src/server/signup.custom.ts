// Hand-written rules for Signup: the hooks the generated router calls and the handlers of its custom actions.
// The spec covers: full shift (capacity), cancelled shift (whileParent), same shift twice (unique), owner signedUpBy.
// Here: no two overlapping shifts for one volunteer, and the shift's filled / spotsLeft kept up to date.
import { and, eq, ne, sql } from "drizzle-orm";
import { shifts } from "../db/shift-schema.ts";
import { signups, type Signup } from "../db/signup-schema.ts";
import { volunteers } from "../db/volunteer-schema.ts";
import type { CreateSignup } from "../shared/signup.ts";
import { HttpError } from "./http.ts";
import type { HookContext, Tx } from "./hooks.ts";

function ms(v: unknown): number {
  return v instanceof Date ? v.getTime() : new Date(String(v)).getTime();
}

/** Sets filled and spotsLeft of a shift from its confirmed sign-ups. */
async function settleShift(db: Tx, shiftId: string): Promise<void> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(signups)
    .where(and(eq(signups.shiftId, shiftId), eq(signups.status, "confirmed")));
  const n = Number(r?.n ?? 0);
  await db
    .update(shifts)
    .set({ filled: n, spotsLeft: sql`greatest(${shifts.cap} - ${n}, 0)` })
    .where(eq(shifts.id, shiftId));
}

/** POST /signups: the shift and volunteer exist, and the volunteer works no other shift that overlaps this one. */
export async function beforeCreate(input: CreateSignup, ctx: HookContext): Promise<CreateSignup> {
  const [shift] = await ctx.db.select().from(shifts).where(eq(shifts.id, input.shiftId));
  if (!shift) throw new HttpError(400, "Choose a shift that exists");
  const [volunteer] = await ctx.db.select({ id: volunteers.id }).from(volunteers).where(eq(volunteers.id, input.volunteerId));
  if (!volunteer) throw new HttpError(400, "Choose a volunteer who exists");
  if (shift.status !== "open") throw new HttpError(409, "This shift is cancelled");
  const others = await ctx.db
    .select({ startsAt: shifts.startsAt, endsAt: shifts.endsAt, title: shifts.title })
    .from(signups)
    .innerJoin(shifts, eq(signups.shiftId, shifts.id))
    .where(and(eq(signups.volunteerId, input.volunteerId), eq(signups.status, "confirmed"), ne(signups.shiftId, shift.id)));
  const start = ms(shift.startsAt);
  const end = ms(shift.endsAt);
  const clash = others.find((o) => ms(o.startsAt) < end && ms(o.endsAt) > start);
  if (clash) throw new HttpError(409, `This volunteer already works "${clash.title}", which overlaps this shift`);
  return input;
}

/** After the insert: the shift's filled and spotsLeft count the new sign-up. */
export async function afterCreate(row: Signup, ctx: HookContext): Promise<void> {
  await settleShift(ctx.db, row.shiftId);
}

/** POST /signups/:id/cancel: the spot is free again. */
export async function cancel(row: Signup, _before: Signup, _body: unknown, ctx: HookContext): Promise<Signup> {
  await settleShift(ctx.db, row.shiftId);
  return row;
}
