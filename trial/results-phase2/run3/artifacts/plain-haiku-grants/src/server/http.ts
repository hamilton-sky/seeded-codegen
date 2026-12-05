import type { Request } from "express";
import type { z } from "zod";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Checks a body or query against a zod schema; a failure is a 400 with the first problem.
export function parseWith<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
    throw new HttpError(400, `${where}${issue.message}`);
  }
  return result.data as z.output<T>;
}

export function userNameOf(req: Request): string | undefined {
  const value = req.get("x-user-id")?.trim();
  return value ? value : undefined;
}

export function roleOf(req: Request): string | undefined {
  const value = req.get("x-user-role")?.trim();
  return value ? value : undefined;
}

export function requireUser(req: Request): string {
  const user = userNameOf(req);
  if (!user) throw new HttpError(401, "Say who you are with the x-user-id header");
  return user;
}

export function requireRole(req: Request, role: string): string {
  const user = requireUser(req);
  if (roleOf(req) !== role) throw new HttpError(403, `Only the ${role} can do this`);
  return user;
}
