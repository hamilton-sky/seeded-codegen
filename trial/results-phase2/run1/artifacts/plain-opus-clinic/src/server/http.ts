import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import type { z } from "zod";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type Role = "reception" | "practitioner" | "manager";

/** Requires a signed-in caller with one of `roles`; answers the user name. */
export function requireRole(req: Request, roles: readonly Role[]): string {
  const userId = (req.header("x-user-id") ?? "").trim();
  if (!userId) throw new HttpError(401, "Sign in first: send your user name in x-user-id");
  const role = (req.header("x-user-role") ?? "").trim();
  if (!(roles as readonly string[]).includes(role)) {
    throw new HttpError(403, `Only ${roles.join(" or ")} may do this`);
  }
  return userId;
}

export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const input = body === undefined ? {} : body;
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw new HttpError(400, "The body must be a JSON object");
  }
  const result = schema.safeParse(input);
  if (!result.success) {
    const message = result.error.issues
      .map((i) => {
        const field = i.path.map(String).join(".");
        return field && !i.message.toLowerCase().includes(field.toLowerCase()) ? `${field}: ${i.message}` : i.message;
      })
      .join("; ");
    throw new HttpError(400, message || "Invalid body");
  }
  return result.data;
}

export function newId(): string {
  return randomUUID();
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const e = (err ?? {}) as { status?: number; statusCode?: number; type?: string; message?: string };
  if (e.type === "entity.parse.failed") {
    res.status(400).json({ error: "The body is not valid JSON" });
    return;
  }
  const status = e.status ?? e.statusCode;
  if (typeof status === "number" && status >= 400 && status < 500) {
    res.status(status).json({ error: e.message || "Bad request" });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
}
