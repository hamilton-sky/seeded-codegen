import type { Request } from "express";
import { roles, type Role } from "../shared/common.ts";
import { HttpError } from "./errors.ts";

export type Caller = { userId: string; role: Role | null };

/** Who is calling, from the x-user-id and x-user-role headers; null when no user was named. */
export function callerOf(req: Request): Caller | null {
  const userId = req.get("x-user-id")?.trim() ?? "";
  if (userId === "") return null;
  const raw = req.get("x-user-role")?.trim() ?? "";
  const role = (roles as readonly string[]).includes(raw) ? (raw as Role) : null;
  return { userId, role };
}

export function requireCaller(req: Request): Caller {
  const who = callerOf(req);
  if (who === null) throw new HttpError(401, "say who you are with an x-user-id header");
  return who;
}

export function requireRole(who: Caller, allowed: readonly Role[], action: string): void {
  if (who.role === null || !allowed.includes(who.role)) {
    throw new HttpError(403, `only ${allowed.join(" or ")} may ${action}`);
  }
}
