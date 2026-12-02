// Hand-written rules for Contact: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import type { CreateContact } from "../shared/contact.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

/**
 * Runs on POST /contacts after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 *
 * The request's rules are all carried by the spec's fields and the shared zod schema: name and email are required
 * and not blank, and email must look like an email address. No rule the spec cannot express is left for this hook,
 * so it passes the validated input through unchanged.
 */
export async function beforeCreate(input: CreateContact, _ctx: HookContext): Promise<CreateContact> {
  return input;
}
