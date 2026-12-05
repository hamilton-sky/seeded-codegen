import type { Request } from "express";
import { HttpError } from "./http.ts";

export interface Caller {
  id: string;
  role: string | null;
}

// The caller comes from two request headers: x-user-id and x-user-role.
export function requireCaller(req: Request): Caller {
  const id = req.get("x-user-id")?.trim();
  if (!id) {
    throw new HttpError(401, "Say who you are with the x-user-id header");
  }
  const role = req.get("x-user-role")?.trim() || null;
  return { id, role };
}

export function requireRole(caller: Caller, roles: readonly string[]): void {
  if (!caller.role || !roles.includes(caller.role)) {
    throw new HttpError(403, `Only ${roles.join(" or ")} may do that`);
  }
}
