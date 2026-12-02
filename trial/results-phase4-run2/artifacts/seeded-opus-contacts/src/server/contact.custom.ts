// Hand-written rules for Contact: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import type { CreateContact } from "../shared/contact.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Runs on POST /contacts after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 *
 * The shared zod schema already refuses a blank name and an email that does not look like
 * something@something.tld; this hook re-checks both so the rule holds even if the schema changes.
 */
export async function beforeCreate(input: CreateContact, _ctx: HookContext): Promise<CreateContact> {
  if (input.name.trim() === "") {
    throw new HttpError(400, "name must not be blank");
  }
  if (!EMAIL.test(input.email)) {
    throw new HttpError(400, "email must be an email");
  }
  return input;
}
