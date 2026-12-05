import type { Request } from "express";
import type { z } from "zod";
import { firstIssue } from "../shared/common.ts";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const notFound = (what: string) => new HttpError(404, `${what} not found`);
export const conflict = (message: string) => new HttpError(409, message);
export const badRequest = (message: string) => new HttpError(400, message);

/** Checks a request body against a schema; a failure is a 400. */
export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("The request body must be a JSON object");
  }
  const result = schema.safeParse(body);
  if (!result.success) throw badRequest(firstIssue(result.error).message);
  return result.data;
}

/** IT staff only: 401 without a user, 403 without the it role. */
export function requireIt(req: Request): void {
  const user = req.get("x-user-id")?.trim();
  if (!user) throw new HttpError(401, "Sign in first: the x-user-id header is missing");
  const role = req.get("x-user-role")?.trim().toLowerCase();
  if (role !== "it") throw new HttpError(403, "Only IT staff may do this");
}

export function param(req: Request, name: string): string {
  const v = req.params[name];
  return typeof v === "string" ? v : "";
}

export function queryString(req: Request, name: string): string | undefined {
  const v = req.query[name];
  if (typeof v === "string") return v;
  if (Array.isArray(v) && typeof v[0] === "string") return v[0];
  return undefined;
}

/** One write at a time, so the rule checks and the writes they guard never interleave. */
let chain: Promise<unknown> = Promise.resolve();
export function serialized<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}
