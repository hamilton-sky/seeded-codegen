import type { Request } from "express";
import type { z } from "zod";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Checks a JSON body against a zod schema; a bad body is a 400. */
export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  if (body === undefined || body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "The request body must be a JSON object");
  }
  const result = schema.safeParse(body);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new HttpError(400, issue ? issue.message : "Invalid input");
  }
  return result.data;
}

function header(req: Request, name: string): string | null {
  const value = req.get(name);
  return value && value.trim() ? value.trim() : null;
}

export function currentUser(req: Request): { id: string | null; role: string | null } {
  const id = header(req, "x-user-id");
  return { id, role: id ? header(req, "x-user-role") : null };
}

export function requireUser(req: Request): string {
  const { id } = currentUser(req);
  if (!id) throw new HttpError(401, "Sign in first: send your user name in x-user-id");
  return id;
}

export function requireChair(req: Request): string {
  const id = requireUser(req);
  if (currentUser(req).role !== "chair") throw new HttpError(403, "Only the panel chair may do this");
  return id;
}

let chain: Promise<unknown> = Promise.resolve();

/** Runs changes one at a time, so checks and writes are never interleaved. */
export function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

export function queryString(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return undefined;
}

export function queryNumber(value: unknown, name: string): number | undefined {
  const s = queryString(value);
  if (s === undefined || s.trim() === "") return undefined;
  const n = Number(s);
  if (!Number.isFinite(n)) throw new HttpError(400, `${name} must be a number`);
  return n;
}
