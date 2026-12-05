import type { Request } from "express";
import type { ZodType } from "zod";

// An error the API answers with a given status and a JSON `error` message.
export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ApiError(400, issue ? issue.message : "invalid body");
  }
  return parsed.data;
}

export type Caller = { userId: string | null; coordinator: boolean };

export function callerOf(req: Request): Caller {
  const raw = req.get("x-user-id");
  const userId = raw && raw.trim() !== "" ? raw.trim() : null;
  return { userId, coordinator: req.get("x-user-role") === "coordinator" };
}

export function requireUser(caller: Caller): string {
  if (caller.userId === null) throw new ApiError(401, "say who you are with the x-user-id header");
  return caller.userId;
}

export function requireCoordinator(caller: Caller): void {
  requireUser(caller);
  if (!caller.coordinator) throw new ApiError(403, "only coordinators can do this");
}

export function notFound(what: string): ApiError {
  return new ApiError(404, `${what} not found`);
}
