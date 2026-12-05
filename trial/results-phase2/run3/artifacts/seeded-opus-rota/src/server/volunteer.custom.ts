// Hand-written rules for Volunteer: the hooks the generated router calls.
// A thrown HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import { eq } from "drizzle-orm";
import type { Volunteer } from "../db/volunteer-schema.ts";
import { signups } from "../db/signup-schema.ts";
import type { CreateVolunteer } from "../shared/volunteer.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";
import { settleSpotsLeft } from "./shift.custom.ts";

export async function beforeCreate(input: CreateVolunteer, _ctx: HookContext): Promise<CreateVolunteer> {
  const userName = input.userName.trim();
  if (userName === "") throw new HttpError(400, "Enter a user name");
  return { ...input, userName };
}

/** Removing a volunteer removes their sign-ups and frees the spots they held. */
export async function beforeDelete(row: Volunteer, ctx: HookContext): Promise<void> {
  const theirs = await ctx.db.select().from(signups).where(eq(signups.volunteerId, row.id));
  if (theirs.length === 0) return;
  await ctx.db.delete(signups).where(eq(signups.volunteerId, row.id));
  for (const shiftId of new Set(theirs.map((s) => s.shiftId))) await settleSpotsLeft(ctx.db, shiftId);
}
