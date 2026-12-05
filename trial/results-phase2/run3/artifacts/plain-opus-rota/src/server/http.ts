import type { Request } from "express";
import type { z } from "zod";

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

/** The caller, who must have said who they are (401 otherwise). */
export function signedIn(req: Request): Caller & { userId: string } {
  const c = caller(req);
  if (!c.userId) throw new HttpError(401, "Sign in first: send your user name in x-user-id");
  return c as Caller & { userId: string };
}

/** A coordinator (401 when nobody is signed in, 403 for anyone else). */
export function coordinator(req: Request): Caller & { userId: string } {
  const c = signedIn(req);
  if (!c.coordinator) throw new HttpError(403, "Only coordinators may do this");
  return c;
}

export function parse<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  const result = schema.safeParse(body ?? {});
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const path = issue?.path.join(".") ?? "";
  let message = issue?.message ?? "Invalid input";
  if (path && !/^[A-Z]/.test(message.replace(/^Invalid input/, "x"))) message = `${path}: ${message}`;
  else if (path && message.startsWith("Invalid input")) message = `${path}: ${message}`;
  throw badRequest(message);
}
