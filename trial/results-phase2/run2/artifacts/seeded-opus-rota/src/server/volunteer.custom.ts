// Hand-written rules for Volunteer: the hooks the generated router calls.
// A thrown HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { eq } from "drizzle-orm";
import type { Volunteer } from "../db/volunteer-schema.ts";
import { signups } from "../db/signup-schema.ts";
import type { CreateVolunteer } from "../shared/volunteer.ts";
import type { HookContext } from "./hooks.ts";
import { recomputeShift } from "./signup.custom.ts";

/** The user name is unique (409 from the database); the hook only trims the name. */
export async function beforeCreate(input: CreateVolunteer, _ctx: HookContext): Promise<CreateVolunteer> {
  return { ...input, fullName: input.fullName.trim() };
}

/** Removing a volunteer removes their sign-ups, and frees their spots on the shifts. */
export async function beforeDelete(row: Volunteer, ctx: HookContext): Promise<void> {
  const rows = await ctx.db.select({ shiftId: signups.shiftId }).from(signups).where(eq(signups.volunteerId, row.id));
  await ctx.db.delete(signups).where(eq(signups.volunteerId, row.id));
  for (const shiftId of new Set(rows.map((r) => r.shiftId))) await recomputeShift(ctx.db, shiftId);
}
