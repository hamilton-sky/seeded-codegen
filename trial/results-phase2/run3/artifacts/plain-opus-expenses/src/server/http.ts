import type { NextFunction, Request, Response } from "express";
import type { z } from "zod";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Checks a request body with a zod schema; a failure is a 400 naming the first problem. */
export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body === undefined || body === null ? {} : body);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue && issue.path.length > 0 ? `${issue.path.map(String).join(".")}: ` : "";
    throw new HttpError(400, issue ? `${where}${issue.message}` : "Invalid input");
  }
  return result.data;
}

export type Caller = { id: string; role: string | null };

export function caller(req: Request): Caller | null {
  const id = req.header("x-user-id")?.trim();
  if (!id) return null;
  const role = req.header("x-user-role")?.trim().toLowerCase() || null;
  return { id, role };
}

export function requireCaller(req: Request): Caller {
  const who = caller(req);
  if (!who) throw new HttpError(401, "Say who you are: send the x-user-id header");
  return who;
}

export function requireRole(req: Request, ...roles: string[]): Caller {
  const who = requireCaller(req);
  if (!who.role || !roles.includes(who.role)) {
    throw new HttpError(403, `Only ${roles.join(" or ")} may do this`);
  }
  return who;
}

/** A query parameter as trimmed text, or undefined when absent or empty. */
export function queryParam(req: Request, name: string): string | undefined {
  const raw = (req.query as Record<string, unknown>)[name];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== "string") return undefined;
  const t = value.trim();
  return t === "" ? undefined : t;
}

export function intParam(req: Request, name: string, fallback: number, min: number, max: number): number {
  const text = queryParam(req, name);
  if (text === undefined) return fallback;
  if (!/^\d+$/.test(text)) throw new HttpError(400, `${name} must be a whole number`);
  const n = Number(text);
  if (n < min || n > max) throw new HttpError(400, `${name} must be between ${min} and ${max}`);
  return n;
}

function pgCode(err: unknown): string | undefined {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null;
  if (e && typeof e.code === "string") return e.code;
  if (e && e.cause && typeof e.cause.code === "string") return e.cause.code;
  return undefined;
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const code = pgCode(err);
  if (code === "23505") {
    res.status(409).json({ error: "That value is already taken" });
    return;
  }
  if (code === "23503") {
    res.status(409).json({ error: "Other rows still refer to this one" });
    return;
  }
  const e = err as { status?: number; statusCode?: number; type?: string; message?: string } | null;
  const status = e?.status ?? e?.statusCode;
  if (typeof status === "number" && status >= 400 && status < 500) {
    const message = e?.type === "entity.parse.failed" ? "The body is not valid JSON" : (e?.message ?? "Bad request");
    res.status(status).json({ error: message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server" });
}
