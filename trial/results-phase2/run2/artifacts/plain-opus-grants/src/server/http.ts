import type { Request } from "express";
import type { z } from "zod";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new HttpError(400, issue ? issue.message : "Invalid input");
  }
  return result.data as z.output<S>;
}

export function userOf(req: Request): string | null {
  const v = req.get("x-user-id");
  return v && v.trim() ? v.trim() : null;
}

export function roleOf(req: Request): string | null {
  const v = req.get("x-user-role");
  return v && v.trim() ? v.trim() : null;
}

export function requireUser(req: Request): string {
  const user = userOf(req);
  if (!user) throw new HttpError(401, "Sign in first: say who you are in x-user-id");
  return user;
}

export function requireChair(req: Request): string {
  const user = requireUser(req);
  if (roleOf(req) !== "chair") throw new HttpError(403, "Only the panel chair may do this");
  return user;
}
