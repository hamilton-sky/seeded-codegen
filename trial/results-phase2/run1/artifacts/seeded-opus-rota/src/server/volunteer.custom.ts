// Hand-written rules for Volunteer: the hooks the generated router calls.
// One volunteer per user name is the unique rule on userName (409); who may create is the permissions block.
import type { CreateVolunteer } from "../shared/volunteer.ts";
import { HttpError } from "./http.ts";
import type { HookContext } from "./hooks.ts";

export async function beforeCreate(input: CreateVolunteer, _ctx: HookContext): Promise<CreateVolunteer> {
  const userName = input.userName.trim();
  if (userName === "") throw new HttpError(400, "Enter a user name");
  return { ...input, userName };
}
