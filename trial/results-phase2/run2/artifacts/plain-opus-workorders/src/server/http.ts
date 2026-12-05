import type { Request } from "express";
import type { z } from "zod";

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

export type Role = "technician" | "supervisor";
export type Caller = { id: string; role: Role | null };

export function caller(req: Request): Caller | null {
  const id = req.get("x-user-id")?.trim();
  if (!id) return null;
  const raw = req.get("x-user-role")?.trim().toLowerCase();
  const role: Role | null = raw === "technician" || raw === "supervisor" ? raw : null;
  return { id, role };
}

export function requireCaller(req: Request): Caller {
  const c = caller(req);
  if (!c) throw unauthorized();
  return c;
}

export function requireSupervisor(req: Request, what: string): Caller {
  const c = requireCaller(req);
  if (c.role !== "supervisor") throw forbidden(`Only a supervisor can ${what}`);
  return c;
}

export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("The body must be a JSON object");
  }
  const r = schema.safeParse(body);
  if (!r.success) {
    const issue = r.error.issues[0];
    const path = issue?.path.join(".");
    const msg = issue?.message ?? "Invalid input";
    throw badRequest(path && !msg.toLowerCase().startsWith(path.toLowerCase()) ? `${path}: ${msg}` : msg);
  }
  return r.data;
}

export function isUniqueViolation(e: unknown): boolean {
  let cur: unknown = e;
  for (let i = 0; i < 4 && cur && typeof cur === "object"; i++) {
    if ((cur as { code?: unknown }).code === "23505") return true;
    cur = (cur as { cause?: unknown }).cause;
  }
  return false;
}
