import type { NextFunction, Request, Response } from "express";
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

/** IT's job: a caller who said nothing is 401, one who is not IT is 403. */
export function requireIt(req: Request): void {
  const user = req.get("x-user-id")?.trim();
  if (!user) throw new HttpError(401, "Sign in first: send your user name in x-user-id");
  if (req.get("x-user-role")?.trim() !== "it") {
    throw new HttpError(403, "Only IT staff (role it) may do this");
  }
}

/** Checks a request body with a zod schema; a bad body is a 400. */
export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("The body must be a JSON object");
  }
  const result = schema.safeParse(body);
  if (!result.success) throw badRequest(firstIssue(result.error));
  return result.data;
}

/** Only the keys the caller actually sent. */
export function sentKeys(body: unknown): Set<string> {
  return new Set(body && typeof body === "object" ? Object.keys(body) : []);
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const e = err as { type?: string; status?: number; code?: string; cause?: { code?: string } };
  if (e?.type === "entity.parse.failed") {
    res.status(400).json({ error: "The body is not valid JSON" });
    return;
  }
  if (typeof e?.status === "number" && e.status >= 400 && e.status < 500) {
    res.status(e.status).json({ error: (err as Error).message || "Bad request" });
    return;
  }
  const code = e?.code ?? e?.cause?.code;
  if (code === "23505") {
    res.status(409).json({ error: "That value is already taken" });
    return;
  }
  if (code === "23503") {
    res.status(409).json({ error: "That row is still in use" });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong on the server" });
}

/**
 * Runs changes one at a time, so a check and the write that follows it are never
 * interleaved with another request (no seat over the count, no third laptop).
 */
export function serialiseWrites() {
  let chain: Promise<void> = Promise.resolve();
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
    const previous = chain;
    let release!: () => void;
    chain = new Promise<void>((resolve) => (release = resolve));
    res.on("finish", release);
    res.on("close", release);
    previous.then(() => next());
  };
}
