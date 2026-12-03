import type { NextFunction, Request, Response } from "express";
import type { z } from "zod";
import { staffRoles, type StaffRole } from "../shared/users.ts";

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

export type Caller = { userId: string | null; role: StaffRole | null };

export function caller(req: Request): Caller {
  const rawId = req.header("x-user-id");
  const userId = rawId && rawId.trim() ? rawId.trim() : null;
  const rawRole = req.header("x-user-role")?.trim().toLowerCase();
  const role = rawRole && (staffRoles as readonly string[]).includes(rawRole) ? (rawRole as StaffRole) : null;
  return { userId, role: userId ? role : null };
}

/** Requires a signed-in caller holding one of `roles` (401 when nobody, 403 when not allowed). */
export function requireRole(req: Request, roles: readonly StaffRole[], what: string): Caller {
  const who = caller(req);
  if (!who.userId) throw new HttpError(401, "Say who you are with the x-user-id header");
  if (!who.role || !roles.includes(who.role)) {
    throw new HttpError(403, `Only ${roles.join(" or ")} users may ${what}`);
  }
  return who;
}

export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  if (body === undefined || body === null || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("The request body must be a JSON object");
  }
  const result = schema.safeParse(body);
  if (!result.success) {
    const issue = result.error.issues[0];
    const path = issue?.path.join(".");
    const message = issue?.message ?? "Invalid input";
    throw badRequest(path && !message.toLowerCase().includes(path.toLowerCase()) ? `${path}: ${message}` : message);
  }
  return result.data;
}

/** Wraps an async handler so thrown errors reach the error middleware. */
export function handle(fn: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };
}

let chain: Promise<unknown> = Promise.resolve();
/** Runs changes one at a time, so checks and writes never interleave. */
export function serialized<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

export function param(req: Request, name: string): string {
  const v = req.params[name];
  return Array.isArray(v) ? String(v[0]) : String(v);
}

export function queryString(req: Request, name: string): string | undefined {
  const v = req.query[name];
  if (v === undefined) return undefined;
  if (Array.isArray(v)) return v.length ? String(v[0]) : undefined;
  return typeof v === "string" ? v : undefined;
}
