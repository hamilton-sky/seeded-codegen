import type { Request } from "express";
import type { z } from "zod";
import { zodMessage } from "../shared/common.ts";
import { ROLES, type Caller, type Role } from "../shared/roles.ts";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const badRequest = (m: string) => new HttpError(400, m);
export const notFound = (m: string) => new HttpError(404, m);
export const conflict = (m: string) => new HttpError(409, m);
export const forbidden = (m: string) => new HttpError(403, m);

/** Who is calling, from the x-user-id and x-user-role headers. */
export function callerOf(req: Request): Caller | null {
  const raw = req.get("x-user-id");
  const userId = raw?.trim();
  if (!userId) return null;
  const roleRaw = req.get("x-user-role")?.trim().toLowerCase();
  const role = (ROLES as readonly string[]).includes(roleRaw ?? "") ? (roleRaw as Role) : null;
  return { userId, role };
}

/** The caller, or a 401 when they did not say who they are. */
export function requireCaller(req: Request, what: string): Caller {
  const caller = callerOf(req);
  if (!caller) throw new HttpError(401, `Say who you are (x-user-id) to ${what}`);
  return caller;
}

export function requireRole(caller: Caller, roles: readonly Role[], what: string): void {
  if (!caller.role || !roles.includes(caller.role)) {
    throw forbidden(`Only ${roles.map((r) => `${r}s`).join(" or ")} may ${what}`);
  }
}

export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  const input = body === undefined || body === null ? {} : body;
  if (typeof input !== "object" || Array.isArray(input)) throw badRequest("The body must be a JSON object");
  const result = schema.safeParse(input);
  if (!result.success) throw badRequest(zodMessage(result.error));
  return result.data;
}

export function routeId(req: Request): string {
  const id = req.params.id;
  return typeof id === "string" ? id : "";
}
