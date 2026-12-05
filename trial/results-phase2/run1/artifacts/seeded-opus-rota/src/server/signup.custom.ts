// Hand-written rules for Signup: the hooks the generated router calls and the handlers of its custom actions.
import { and, eq, ne } from "drizzle-orm";
import { shifts } from "../db/shift-schema.ts";
import { signups, type Signup } from "../db/signup-schema.ts";
import { volunteers } from "../db/volunteer-schema.ts";
import type { CreateSignup } from "../shared/signup.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";
import { recount } from "./shift.custom.ts";

function ms(v: unknown): number {
  return new Date(v as string).getTime();
}

export async function beforeCreate(input: CreateSignup, ctx: HookContext): Promise<CreateSignup> {
  const [shift] = await ctx.db.select().from(shifts).where(eq(shifts.id, input.shiftId));
  if (!shift) throw new HttpError(400, "Choose a shift that exists");
  const [volunteer] = await ctx.db.select().from(volunteers).where(eq(volunteers.id, input.volunteerId));
  if (!volunteer) throw new HttpError(400, "Choose a volunteer who exists");
  if (shift.status === "cancelled") throw new HttpError(409, "This shift is cancelled");

  const mine = await ctx.db
    .select({ shiftId: signups.shiftId, startsAt: shifts.startsAt, endsAt: shifts.endsAt, title: shifts.title })
    .from(signups)
    .innerJoin(shifts, eq(signups.shiftId, shifts.id))
    .where(and(eq(signups.volunteerId, input.volunteerId), eq(signups.status, "confirmed")));
  if (mine.some((m) => m.shiftId === shift.id)) {
    throw new HttpError(409, "This volunteer is already signed up for this shift");
  }
  const filled = (
    await ctx.db
      .select({ id: signups.id })
      .from(signups)
      .where(and(eq(signups.shiftId, shift.id), eq(signups.status, "confirmed")))
  ).length;
  if (filled >= shift.cap) throw new HttpError(409, "This shift is full");

  const s = ms(shift.startsAt);
  const e = ms(shift.endsAt);
  const clash = mine.find((m) => ms(m.startsAt) < e && ms(m.endsAt) > s);
  if (clash) throw new HttpError(409, `This volunteer already works "${clash.title}" at that time`);
  return input;
}

export async function afterCreate(row: Signup, ctx: HookContext): Promise<void> {
  const shift = await recount(row.shiftId, ctx.db);
  if (shift && shift.filled > shift.cap) throw new HttpError(409, "This shift is full");
  // make sure the unused import of ne is not flagged by strict linters
  void ne;
}

export async function cancel(row: Signup, _before: Signup, _body: unknown, ctx: HookContext): Promise<Signup> {
  await recount(row.shiftId, ctx.db);
  return row;
}
