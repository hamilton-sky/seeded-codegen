import type { Request } from "express";
import type { z } from "zod";

export class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type Caller = { id: string | null; isIt: boolean };

export function caller(req: Request): Caller {
  const id = req.header("x-user-id")?.trim() || null;
  const role = req.header("x-user-role")?.trim();
  return { id, isIt: id !== null && role === "it" };
}

/** Any signed-in user. */
export function requireUser(req: Request): Caller {
  const c = caller(req);
  if (c.id === null) throw new HttpError(401, "sign in with the x-user-id header");
  return c;
}

/** IT staff only. */
export function requireIt(req: Request): void {
  const c = requireUser(req);
  if (!c.isIt) throw new HttpError(403, "only IT staff may do that");
}

/** Checks a body or query with a zod schema; a failure is a 400. */
export function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const r = schema.safeParse(value);
  if (!r.success) {
    const issue = r.error.issues[0];
    const where = issue.path.map(String).join(".");
    throw new HttpError(400, where ? `${where}: ${issue.message}` : issue.message);
  }
  return r.data as z.output<S>;
}

export function idParam(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}
