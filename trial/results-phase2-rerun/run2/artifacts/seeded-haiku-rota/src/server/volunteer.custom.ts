// Hand-written rules for Volunteer: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
import { and, eq, sql } from "drizzle-orm";
import { shifts } from "../db/shift-schema.ts";
import { signups } from "../db/signup-schema.ts";
import type { Volunteer } from "../db/volunteer-schema.ts";
import type { CreateVolunteer } from "../shared/volunteer.ts";
import type { HookContext } from "./hooks.ts";

/**
 * Runs on POST /volunteers after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 *
 * Not enforced here: a signed-in non-coordinator may add only themselves under their own user name. The hook
 * receives no caller identity, so that check needs the request's user passed to hooks (see the notes in the reply).
 */
export async function beforeCreate(input: CreateVolunteer, _ctx: HookContext): Promise<CreateVolunteer> {
  return input;
}

/**
 * Runs on DELETE /volunteers/:id with the current row, before the delete. Throw new HttpError(status, message) to
 * refuse the request: nothing is deleted. ctx.db is the transaction this hook and the delete share.
 */
export async function beforeDelete(row: Volunteer, ctx: HookContext): Promise<void> {
  // The volunteer's confirmed sign-ups are removed by the cascade, which would leave each shift's spotsLeft short.
  // Give the spot back first, in the same transaction.
  const held = await ctx.db
    .select({ shiftId: signups.shiftId })
    .from(signups)
    .where(and(eq(signups.volunteerId, row.id), eq(signups.status, "confirmed")));
  for (const { shiftId } of held) {
    await ctx.db
      .update(shifts)
      .set({ spotsLeft: sql`${shifts.spotsLeft} + 1` })
      .where(eq(shifts.id, shiftId));
  }
}
