import type { NextFunction, Request, Response } from "express";
import type { z } from "zod";
import { firstIssueMessage } from "../shared/common.ts";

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

export const staffRoles = ["recruiter", "interviewer", "manager"] as const;
export type StaffRole = (typeof staffRoles)[number];

export type Caller = { userId: string; role: StaffRole | null };

function header(req: Request, name: string): string {
  const v = req.headers[name];
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

/** The caller, who must have said who they are (401 otherwise). */
export function requireUser(req: Request): Caller {
  const userId = header(req, "x-user-id");
  if (!userId) throw new HttpError(401, "Say who you are with the x-user-id header");
  const raw = header(req, "x-user-role").toLowerCase();
  const role = (staffRoles as readonly string[]).includes(raw) ? (raw as StaffRole) : null;
  return { userId, role };
}

/** The caller, who must hold one of `roles` (401 when anonymous, 403 otherwise). */
export function requireRole(req: Request, roles: readonly StaffRole[], what: string): Caller {
  const caller = requireUser(req);
  if (!caller.role || !roles.includes(caller.role)) {
    throw new HttpError(403, `Only a ${roles.join(" or ")} may ${what}`);
  }
  return caller;
}

export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const input = body === undefined || body === null ? {} : body;
  if (typeof input !== "object" || Array.isArray(input)) {
    throw badRequest("The body must be a JSON object");
  }
  const result = schema.safeParse(input);
  if (!result.success) throw badRequest(firstIssueMessage(result.error));
  return result.data;
}

/** A single query parameter as text, or undefined. */
export function queryText(req: Request, name: string): string | undefined {
  const v = req.query[name];
  if (v === undefined) return undefined;
  if (typeof v === "string") return v;
  throw badRequest(`${name} must be given once`);
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const e = err as { type?: string; status?: number; message?: string };
  if (e && e.type === "entity.parse.failed") {
    res.status(400).json({ error: "The body is not valid JSON" });
    return;
  }
  if (e && typeof e.status === "number" && e.status >= 400 && e.status < 500) {
    res.status(e.status).json({ error: e.message ?? "Bad request" });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong" });
}
