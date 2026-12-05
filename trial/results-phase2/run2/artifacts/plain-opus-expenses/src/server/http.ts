import type { NextFunction, Request, Response } from "express";
import type { ZodType } from "zod";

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
export const unauthorized = (m = "Sign in first: send your user name in the x-user-id header") => new HttpError(401, m);

export interface Caller {
  userId: string;
  role: string | null;
}

export function caller(req: Request): Caller | null {
  const id = req.header("x-user-id")?.trim();
  if (!id) return null;
  const role = req.header("x-user-role")?.trim().toLowerCase() || null;
  return { userId: id, role };
}

export function requireCaller(req: Request): Caller {
  const c = caller(req);
  if (!c) throw unauthorized();
  return c;
}

export function requireRole(req: Request, roles: string[], what: string): Caller {
  const c = requireCaller(req);
  if (!c.role || !roles.includes(c.role)) throw forbidden(`Only ${roles.join(" or ")} may ${what}`);
  return c;
}

export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  if (body === undefined || body === null || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("The request body must be a JSON object");
  }
  const r = schema.safeParse(body);
  if (!r.success) {
    const issue = r.error.issues[0];
    const field = issue.path.join(".");
    const msg = issue.message;
    throw badRequest(field && !msg.toLowerCase().startsWith(field.toLowerCase().slice(0, 4)) ? `${field}: ${msg}` : msg);
  }
  return r.data;
}

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<unknown> | unknown;

/** Express 5 forwards rejected promises, but this keeps the handlers' types simple. */
export const h = (fn: Handler) => (req: Request, res: Response, next: NextFunction) =>
  Promise.resolve(fn(req, res, next)).catch(next);

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const e = err as { status?: number; statusCode?: number; type?: string; message?: string };
  const status = e?.status ?? e?.statusCode;
  if (typeof status === "number" && status >= 400 && status < 500) {
    const message = e.type === "entity.parse.failed" ? "The request body is not valid JSON" : e.message || "Bad request";
    res.status(status).json({ error: message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server" });
}
