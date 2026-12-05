import type { Request } from "express";
import type { z } from "zod";
import { issuesMessage } from "../shared/errors.ts";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const badRequest = (m: string) => new HttpError(400, m);
export const notFound = (m: string) => new HttpError(404, m);
export const conflict = (m: string) => new HttpError(409, m);

export type Caller = { userId: string; coordinator: boolean };

/** Who is calling, from x-user-id / x-user-role, or null. */
export function callerOf(req: Request): Caller | null {
  const userId = String(req.get("x-user-id") ?? "").trim();
  if (!userId) return null;
  const role = String(req.get("x-user-role") ?? "").trim().toLowerCase();
  return { userId, coordinator: role === "coordinator" };
}

/** The caller; 401 when nobody said who they are. */
export function requireCaller(req: Request): Caller {
  const caller = callerOf(req);
  if (!caller) throw new HttpError(401, "Sign in first: send x-user-id");
  return caller;
}

/** A coordinator caller; 401 without a caller, 403 for anyone else. */
export function requireCoordinator(req: Request): Caller {
  const caller = requireCaller(req);
  if (!caller.coordinator) throw new HttpError(403, "Only coordinators may do this");
  return caller;
}

/** Parses a JSON body with a zod schema; 400 when it fails. */
export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  if (body === undefined || body === null || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("The body must be a JSON object");
  }
  const result = schema.safeParse(body);
  if (!result.success) throw badRequest(issuesMessage(result.error));
  return result.data;
}

/** Serialises writes so rule checks and inserts cannot interleave. */
let chain: Promise<unknown> = Promise.resolve();
export function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}
