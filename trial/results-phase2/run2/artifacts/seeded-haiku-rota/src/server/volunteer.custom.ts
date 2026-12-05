// Hand-written rules for Volunteer: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
import { and, eq, sql } from 'drizzle-orm';
import { shifts } from '../db/shift-schema.ts';
import { signups } from '../db/signup-schema.ts';
import type { Volunteer } from '../db/volunteer-schema.ts';
import type { CreateVolunteer } from '../shared/volunteer.ts';
import type { HookContext } from './hooks.ts';

/**
 * Runs on POST /volunteers after the body validated, before the insert. Returns the input as is.
 */
export async function beforeCreate(input: CreateVolunteer, _ctx: HookContext): Promise<CreateVolunteer> {
  return input;
}

/**
 * Runs on DELETE /volunteers/:id before the delete. Removing a volunteer removes their sign-ups (the database cascade),
 * so each confirmed sign-up they hold first gives its spot back to its shift.
 */
export async function beforeDelete(row: Volunteer, ctx: HookContext): Promise<void> {
  const held = await ctx.db
    .select({ shiftId: signups.shiftId })
    .from(signups)
    .where(and(eq(signups.volunteerId, row.id), eq(signups.status, 'confirmed')));
  for (const sign of held) {
    await ctx.db
      .update(shifts)
      .set({ filled: sql`${shifts.filled} - 1`, spotsLeft: sql`${shifts.spotsLeft} + 1` })
      .where(eq(shifts.id, sign.shiftId));
  }
}
