// Hand-written rules for Volunteer: the hooks the generated router calls.
// The user name is unique (spec); here it is trimmed so " ann" and "ann" are not two volunteers.
// Note: the hook context carries no caller, so "a non-coordinator may add only themselves" cannot be checked here.
import type { CreateVolunteer } from "../shared/volunteer.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

export async function beforeCreate(input: CreateVolunteer, _ctx: HookContext): Promise<CreateVolunteer> {
  const userName = input.userName.trim();
  if (userName === "") throw new HttpError(400, "Enter a user name");
  return { ...input, userName };
}
