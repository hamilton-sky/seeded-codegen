// Hand-written rules for Volunteer: the hooks the generated router calls and the handlers of its custom actions.
import { and, eq, sql } from "drizzle-orm";
import type { Volunteer } from "../db/volunteer-schema.ts";
import { shifts } from "../db/shift-schema.ts";
import { signups } from "../db/signup-schema.ts";
import type { CreateVolunteer } from "../shared/volunteer.ts";
import type { HookContext } from "./hooks.ts";

/** Runs on POST /volunteers before the insert. The user name is unique (the spec's rule answers 409). */
export async function beforeCreate(input: CreateVolunteer, _ctx: HookContext): Promise<CreateVolunteer> {
  return input;
}

/**
 * Runs on DELETE /volunteers/:id before the delete: removing a volunteer removes their sign-ups too, and each shift
 * they held gets its spot back.
 */
export async function beforeDelete(row: Volunteer, ctx: HookContext): Promise<void> {
  const held = await ctx.db
    .select({ shiftId: signups.shiftId })
    .from(signups)
    .where(and(eq(signups.volunteerId, row.id), eq(signups.status, "confirmed")));
  for (const h of held) {
    await ctx.db
      .update(shifts)
      .set({
        filled: sql`${shifts.filled} - 1`,
        spotsLeft: sql`${shifts.spotsLeft} + 1`,
      })
      .where(eq(shifts.id, h.shiftId));
  }
  await ctx.db.delete(signups).where(eq(signups.volunteerId, row.id));
}
