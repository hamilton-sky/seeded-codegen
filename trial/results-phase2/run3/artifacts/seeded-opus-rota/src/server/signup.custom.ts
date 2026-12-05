// Hand-written rules for Signup: the hooks the generated router calls and the handlers of its custom actions.
// A thrown HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { and, eq } from "drizzle-orm";
import { shifts } from "../db/shift-schema.ts";
import { signups, type Signup } from "../db/signup-schema.ts";
import { volunteers } from "../db/volunteer-schema.ts";
import type { CreateSignup } from "../shared/signup.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";
import { confirmedCount, settleSpotsLeft } from "./shift.custom.ts";

function ms(v: unknown): number {
  return new Date(v as string | Date).getTime();
}

export async function beforeCreate(input: CreateSignup, ctx: HookContext): Promise<CreateSignup> {
  const [shift] = await ctx.db.select().from(shifts).where(eq(shifts.id, input.shiftId));
  if (!shift) throw new HttpError(400, "Choose a shift that exists");
  const [volunteer] = await ctx.db.select().from(volunteers).where(eq(volunteers.id, input.volunteerId));
  if (!volunteer) throw new HttpError(400, "Choose a volunteer that exists");
  if (shift.status !== "open") throw new HttpError(409, "This shift is cancelled");
  const filled = await confirmedCount(ctx.db, shift.id);
  if (filled >= shift.cap) throw new HttpError(409, "This shift is full");
  const mine = await ctx.db
    .select({ shiftId: shifts.id, startsAt: shifts.startsAt, endsAt: shifts.endsAt })
    .from(signups)
    .innerJoin(shifts, eq(signups.shiftId, shifts.id))
    .where(and(eq(signups.volunteerId, volunteer.id), eq(signups.status, "confirmed")));
  const s = ms(shift.startsAt);
  const e = ms(shift.endsAt);
  for (const other of mine) {
    if (other.shiftId === shift.id) throw new HttpError(409, "This volunteer is already signed up for this shift");
    if (ms(other.startsAt) < e && s < ms(other.endsAt)) {
      throw new HttpError(409, "This volunteer is already on a shift at that time");
    }
  }
  return input;
}

export async function afterCreate(row: Signup, ctx: HookContext): Promise<void> {
  await settleSpotsLeft(ctx.db, row.shiftId);
}

/** A cancelled sign-up frees its spot. */
export async function cancel(row: Signup, _before: Signup, _body: unknown, ctx: HookContext): Promise<Signup> {
  await settleSpotsLeft(ctx.db, row.shiftId);
  const [fresh] = await ctx.db.select().from(signups).where(eq(signups.id, row.id));
  return fresh ?? row;
}
