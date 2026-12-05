import type { NextFunction, Request, Response } from "express";
import type { z } from "zod";
import { formatZodError } from "../shared/common.ts";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const badRequest = (message: string) => new HttpError(400, message);
export const notFound = (message: string) => new HttpError(404, message);
export const conflict = (message: string) => new HttpError(409, message);

/** Parses a request body with a zod schema, or throws a 400. */
export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  if (body === undefined || body === null || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("The request body must be a JSON object");
  }
  const result = schema.safeParse(body);
  if (!result.success) throw badRequest(formatZodError(result.error));
  return result.data;
}

/** Serialises write operations so rule checks and the writes they guard never interleave. */
let chain: Promise<unknown> = Promise.resolve();
export function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const run = chain.then(work, work);
  chain = run.catch(() => undefined);
  return run;
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  const e = err as { type?: string; status?: number; message?: string; code?: string };
  if (e && e.type === "entity.parse.failed") {
    res.status(400).json({ error: "The request body is not valid JSON" });
    return;
  }
  if (e && typeof e.status === "number" && e.status >= 400 && e.status < 500) {
    res.status(e.status).json({ error: e.message ?? "Bad request" });
    return;
  }
  if (e && e.code === "23505") {
    res.status(409).json({ error: "That value is already taken" });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
}

/** Formats a date as UTC ISO without milliseconds when they are zero. */
export function isoUtc(date: Date): string {
  return date.toISOString().replace(".000Z", "Z");
}
