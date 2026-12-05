import type { Request } from "express";
import type { z } from "zod";
import { check } from "../shared/check.ts";

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Who is calling, from the x-user-id and x-user-role headers.
export function callerOf(req: Request): { id: string | null; role: string | null } {
  return {
    id: req.header("x-user-id")?.trim() || null,
    role: req.header("x-user-role")?.trim() || null,
  };
}

export function requireUser(req: Request): string {
  const { id } = callerOf(req);
  if (!id) throw new HttpError(401, "Say who you are with the x-user-id header");
  return id;
}

export function requireRole(req: Request, role: string): string {
  const id = requireUser(req);
  if (callerOf(req).role !== role) throw new HttpError(403, `Only a ${role} may do this`);
  return id;
}

export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const result = check(schema, body);
  if (!result.ok) throw new HttpError(400, result.issues[0]?.message ?? "Invalid input");
  return result.data;
}

// True when the database refused a row because a unique column already holds that value.
export function isUniqueViolation(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < 5 && typeof current === "object" && current !== null; depth++) {
    if ("code" in current && current.code === "23505") return true;
    current = "cause" in current ? current.cause : undefined;
  }
  return false;
}
