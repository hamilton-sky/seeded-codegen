// Hand-written rules for Volunteer: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets is not declared: the generated tests treat every server-set and defaulted field as one a hook may change.
import type { Volunteer } from "../db/volunteer-schema.ts";
import type { CreateVolunteer } from "../shared/volunteer.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/**
 * Runs on POST /volunteers after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateVolunteer, _ctx: HookContext): Promise<CreateVolunteer> {
  return input;
}

/**
 * Runs on DELETE /volunteers/:id with the current row, before the delete. Throw new HttpError(status, message) to
 * refuse the request: nothing is deleted. ctx.db is the transaction this hook and the delete share.
 */
export async function beforeDelete(_row: Volunteer, _ctx: HookContext): Promise<void> {
}
