// Hand-written rules for Volunteer: the hooks the generated router calls.
// A thrown HttpError(status, message) answers that status with {"error": message}.
// The one-user-name-per-volunteer rule is the unique column. The rule that a signed-in user may add only themselves
// needs the caller's id, which hooks cannot see (see the note in the reply), so it is not enforced here.
import type { CreateVolunteer } from "../shared/volunteer.ts";
import type { HookContext } from "./hooks.ts";

/**
 * Runs on POST /volunteers after the body validated, before the insert. Return the input to insert, as is or
 * changed.
 */
export async function beforeCreate(input: CreateVolunteer, _ctx: HookContext): Promise<CreateVolunteer> {
  return input;
}
