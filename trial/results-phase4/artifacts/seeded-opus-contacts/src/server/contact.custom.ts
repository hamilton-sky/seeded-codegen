// Hand-written rules for Contact: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
import type { CreateContact } from "../shared/contact.ts";
import type { HookContext } from "./hooks.ts";
import { HttpError } from "./http.ts";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@.]+$/;

/**
 * Runs on POST /contacts after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written.
 */
export async function beforeCreate(input: CreateContact, _ctx: HookContext): Promise<CreateContact> {
  if (typeof input.name !== "string" || input.name.trim() === "") {
    throw new HttpError(400, "name must not be blank");
  }
  if (typeof input.email !== "string" || !EMAIL_PATTERN.test(input.email)) {
    throw new HttpError(400, "email must be a valid email address");
  }
  return input;
}
