import type { Request } from "express";
import type { ZodType } from "zod";

export class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function fail(status: number, message: string): never {
  throw new HttpError(status, message);
}

function header(req: Request, name: string): string | undefined {
  const value = req.get(name)?.trim();
  return value ? value : undefined;
}

export function caller(req: Request): { userId?: string; role?: string } {
  return { userId: header(req, "x-user-id"), role: header(req, "x-user-role") };
}

export function requireUser(req: Request): string {
  const { userId } = caller(req);
  if (!userId) fail(401, "Sign in first: send your user name in the x-user-id header");
  return userId;
}

export function requireChair(req: Request): string {
  const userId = requireUser(req);
  if (caller(req).role !== "chair") fail(403, "Only the panel chair can do this");
  return userId;
}

/** Checks a request body with a zod schema; the first problem becomes a 400. */
export function parseBody<T>(schema: ZodType<T, any>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue.path.join(".");
    fail(400, where ? `${where}: ${issue.message}` : issue.message);
  }
  return result.data;
}
