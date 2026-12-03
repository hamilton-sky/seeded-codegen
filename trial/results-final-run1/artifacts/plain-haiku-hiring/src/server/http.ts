import type { Request } from "express";
import { z } from "zod";
import { staffRoles, type StaffRole } from "../shared/enums.ts";

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const badRequest = (message: string) => new HttpError(400, message);
export const forbidden = (message: string) => new HttpError(403, message);
export const notFound = (what: string) => new HttpError(404, `${what} not found`);
export const conflict = (message: string) => new HttpError(409, message);

export interface Caller {
  id: string;
  role: StaffRole | null;
}

function header(req: Request, name: string): string | null {
  const value = req.get(name)?.trim();
  return value ? value : null;
}

// Who is calling, from the x-user-id and x-user-role headers. No id means 401.
export function requireUser(req: Request): Caller {
  const id = header(req, "x-user-id");
  if (!id) throw new HttpError(401, "Say who you are with the x-user-id header");
  const roleName = header(req, "x-user-role") ?? "";
  const role = (staffRoles as readonly string[]).includes(roleName) ? (roleName as StaffRole) : null;
  return { id, role };
}

// A signed-in caller whose role is one of `allowed`. Anything else is 403.
export function requireRole(req: Request, allowed: readonly StaffRole[]): Caller {
  const caller = requireUser(req);
  if (caller.role === null || !allowed.includes(caller.role)) {
    throw forbidden(`Only ${allowed.join(" or ")} may do this`);
  }
  return caller;
}

export function describe(error: z.ZodError): string {
  const issue = error.issues[0];
  const where = issue.path.map(String).join(".");
  return where ? `${where}: ${issue.message}` : issue.message;
}

export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const result = schema.safeParse(body ?? {});
  if (!result.success) throw badRequest(describe(result.error));
  return result.data as z.output<T>;
}

// Query values as strings, with empty values dropped (so ?department= means no filter).
export function queryFilters(query: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === "string" && value !== "") out[key] = value;
  }
  return out;
}

export function parseQuery<T extends z.ZodType>(schema: T, query: Record<string, string>): z.output<T> {
  const result = schema.safeParse(query);
  if (!result.success) throw badRequest(describe(result.error));
  return result.data as z.output<T>;
}
