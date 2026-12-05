import type { Request } from "express";
import type { z } from "zod";
import { firstIssueMessage } from "../shared/common.ts";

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

export function callerOf(req: Request): Caller | null {
  const userId = req.header("x-user-id")?.trim();
  if (!userId) return null;
  const role = req.header("x-user-role")?.trim().toLowerCase() || null;
  return { userId, role };
}

/** 401 when nobody says who they are, 403 when their role may not. */
export function requireRole(req: Request, roles: readonly Role[]): Caller {
  const caller = callerOf(req);
  if (!caller) throw new HttpError(401, "Sign in first: send x-user-id (and x-user-role)");
  if (!caller.role || !(roles as readonly string[]).includes(caller.role)) {
    throw new HttpError(403, `Only ${roles.join(" or ")} may do this`);
  }
  return caller;
}

export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  const input = body === undefined ? {} : body;
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw new HttpError(400, "The body must be a JSON object");
  }
  const result = schema.safeParse(input);
  if (!result.success) throw new HttpError(400, firstIssueMessage(result.error));
  return result.data;
}

/** Serialises async work, so a check and the write after it are never interleaved. */
export function createLock() {
  let tail: Promise<unknown> = Promise.resolve();
  return function run<T>(fn: () => Promise<T>): Promise<T> {
    const next = tail.then(fn, fn);
    tail = next.catch(() => undefined);
    return next;
  };
}
