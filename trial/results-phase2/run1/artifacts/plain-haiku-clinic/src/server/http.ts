import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { PAGE_SIZE_DEFAULT, PAGE_SIZE_MAX, type Role } from "../shared/common.ts";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** A query parameter given once, or undefined when absent. */
export function queryText(req: Request, name: string): string | undefined {
  const value = req.query[name];
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new HttpError(400, `${name} must be given once`);
  return value;
}

function intParam(raw: string | undefined, fallback: number, min: number, max: number, name: string): number {
  if (raw === undefined || raw === "") return fallback;
  if (!/^\d+$/.test(raw)) throw new HttpError(400, `${name} must be a whole number`);
  const n = Number(raw);
  if (n < min || n > max) throw new HttpError(400, `${name} must be between ${min} and ${max}`);
  return n;
}

export function listPage(req: Request): { limit: number; offset: number } {
  return {
    limit: intParam(queryText(req, "limit"), PAGE_SIZE_DEFAULT, 1, PAGE_SIZE_MAX, "limit"),
    offset: intParam(queryText(req, "offset"), 0, 0, Number.MAX_SAFE_INTEGER, "offset"),
  };
}

/** 401 when no user is named, 403 when the named user's role is not one of `roles`. */
export function requireRole(req: Request, roles: readonly Role[]): { userId: string; role: Role } {
  const userId = req.get("x-user-id")?.trim();
  if (!userId) throw new HttpError(401, "Say who you are with the x-user-id header");
  const role = req.get("x-user-role")?.trim();
  const match = roles.find((r) => r === role);
  if (!match) throw new HttpError(403, `This needs the role ${roles.join(" or ")}`);
  return { userId, role: match };
}

export function zodMessage(err: ZodError): string {
  return err.issues
    .map((issue) => {
      const path = issue.path.join(".");
      return path ? `${path}: ${issue.message}` : issue.message;
    })
    .join("; ");
}

export function notFound(_req: Request, res: Response): void {
  res.status(404).json({ error: "No such route" });
}

export function errorHandler(err: unknown, _req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({ error: zodMessage(err) });
    return;
  }
  const e = err as { status?: number; type?: string; message?: string };
  if (typeof e?.status === "number" && e.status >= 400 && e.status < 500) {
    const message = e.type === "entity.parse.failed" ? "Body is not valid JSON" : (e.message ?? "Bad request");
    res.status(e.status).json({ error: message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Internal error" });
}
