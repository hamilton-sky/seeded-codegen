import type { Request } from "express";
import type { z } from "zod";
import { zodMessage } from "../shared/common.ts";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const ROLES = ["reception", "practitioner", "manager"] as const;
export type Role = (typeof ROLES)[number];

export interface Caller {
  userId: string;
  role: string | null;
}

function header(req: Request, name: string): string | null {
  const v = req.get(name);
  return v && v.trim() ? v.trim() : null;
}

/** Who is calling, or null when nobody said. */
export function caller(req: Request): Caller | null {
  const userId = header(req, "x-user-id");
  if (!userId) return null;
  return { userId, role: header(req, "x-user-role")?.toLowerCase() ?? null };
}

/** Requires a caller holding one of the given roles: 401 when nobody said, 403 when the role may not. */
export function requireRole(req: Request, roles: readonly Role[], what: string): Caller {
  const who = caller(req);
  if (!who) throw new HttpError(401, "Sign in first: send x-user-id (and x-user-role)");
  if (!who.role || !roles.includes(who.role as Role)) {
    throw new HttpError(403, `Only ${roles.join(" or ")} may ${what}`);
  }
  return who;
}

export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  if (body === undefined || body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "The body must be a JSON object");
  }
  const result = schema.safeParse(body);
  if (!result.success) throw new HttpError(400, zodMessage(result.error));
  return result.data;
}

/** Runs tasks one after another, so a check and the write it guards cannot interleave. */
export function createLock() {
  let tail: Promise<unknown> = Promise.resolve();
  return function withLock<T>(task: () => Promise<T>): Promise<T> {
    const run = tail.then(task, task);
    tail = run.catch(() => undefined);
    return run;
  };
}
