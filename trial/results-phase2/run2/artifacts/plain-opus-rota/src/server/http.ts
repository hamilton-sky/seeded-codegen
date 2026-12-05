import type { NextFunction, Request, Response } from "express";
import type { z } from "zod";
import { zodMessage } from "../shared/errors.ts";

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

export type Caller = { userId: string | null; coordinator: boolean };

export function caller(req: Request): Caller {
  const raw = req.header("x-user-id");
  const userId = raw && raw.trim() ? raw.trim() : null;
  const role = (req.header("x-user-role") ?? "").trim().toLowerCase();
  return { userId, coordinator: userId !== null && role === "coordinator" };
}

/** The caller must say who they are (401). */
export function requireUser(req: Request): Caller & { userId: string } {
  const c = caller(req);
  if (!c.userId) throw new HttpError(401, "Sign in first: send your user name in x-user-id");
  return { ...c, userId: c.userId };
}

/** The caller must be a coordinator (401 when anonymous, 403 otherwise). */
export function requireCoordinator(req: Request): Caller & { userId: string } {
  const c = requireUser(req);
  if (!c.coordinator) throw new HttpError(403, "Only coordinators may do this");
  return c;
}

export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("The request body must be a JSON object");
  }
  const result = schema.safeParse(body);
  if (!result.success) throw badRequest(zodMessage(result.error));
  return result.data;
}

/** Wraps an async handler so its errors reach the error middleware. */
export function handle(fn: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };
}

/** Serialises writes so the capacity and overlap checks cannot race. */
let chain: Promise<unknown> = Promise.resolve();
export function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

export function iso(d: Date): string {
  return d.toISOString().replace(".000Z", "Z");
}

export function queryString(v: unknown): string | undefined {
  if (typeof v === "string") return v;
  if (Array.isArray(v) && typeof v[0] === "string") return v[0];
  return undefined;
}
