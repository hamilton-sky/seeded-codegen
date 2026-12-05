import type { Request } from "express";
import type { z } from "zod";
import { formatZodError } from "../shared/errors.ts";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type Caller = { id: string; role: string | null };

export function getCaller(req: Request): Caller | null {
  const id = (req.get("x-user-id") ?? "").trim();
  if (!id) return null;
  const role = (req.get("x-user-role") ?? "").trim().toLowerCase();
  return { id, role: role || null };
}

export function requireCaller(req: Request): Caller {
  const caller = getCaller(req);
  if (!caller) throw new HttpError(401, "Sign in first: say who you are in the x-user-id header");
  return caller;
}

export function isSupervisor(caller: Caller | null): boolean {
  return caller?.role === "supervisor";
}

export function requireSupervisor(req: Request): Caller {
  const caller = requireCaller(req);
  if (!isSupervisor(caller)) throw new HttpError(403, "Only a supervisor may do this");
  return caller;
}

export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const result = schema.safeParse(body);
  if (!result.success) throw new HttpError(400, formatZodError(result.error));
  return result.data as z.output<S>;
}

/** True when a database error is a unique-constraint violation. */
export function isUniqueViolation(err: unknown): boolean {
  let e: unknown = err;
  for (let i = 0; i < 4 && e && typeof e === "object"; i++) {
    if ((e as { code?: unknown }).code === "23505") return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}
