import type { Request } from "express";
import type { z } from "zod";
import { ROLES, type Caller, type Role } from "../shared/users.ts";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const badRequest = (m: string) => new HttpError(400, m);
export const unauthorized = (m = "Sign in first: send your user name in x-user-id") => new HttpError(401, m);
export const forbidden = (m: string) => new HttpError(403, m);
export const notFound = (m: string) => new HttpError(404, m);
export const conflict = (m: string) => new HttpError(409, m);

export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  if (body === undefined || body === null || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("The body must be a JSON object");
  }
  const result = schema.safeParse(body);
  if (!result.success) {
    const issue = result.error.issues[0];
    const path = issue?.path.join(".");
    const message = issue?.message ?? "Invalid body";
    throw badRequest(path && !message.toLowerCase().startsWith(String(issue?.path[0]).toLowerCase()) ? `${path}: ${message}` : message);
  }
  return result.data;
}

export function caller(req: Request): Caller {
  const rawId = req.header("x-user-id");
  const userId = rawId && rawId.trim() ? rawId.trim() : null;
  const rawRole = req.header("x-user-role")?.trim().toLowerCase();
  const role = rawRole && (ROLES as readonly string[]).includes(rawRole) ? (rawRole as Role) : null;
  return { userId, role: userId ? role : null };
}

export function requireUser(req: Request): { userId: string; role: Role | null } {
  const c = caller(req);
  if (!c.userId) throw unauthorized();
  return { userId: c.userId, role: c.role };
}

export function requireSupervisor(req: Request, what: string): { userId: string; role: Role | null } {
  const c = requireUser(req);
  if (c.role !== "supervisor") throw forbidden(`Only a supervisor may ${what}`);
  return c;
}

export const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
