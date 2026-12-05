import type { Request } from "express";
import type { ZodType } from "zod";

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type Role = "technician" | "supervisor";

export interface Caller {
  id: string;
  role: Role | null;
}

/** Who is calling, from the x-user-id and x-user-role headers; null when nobody is signed in. */
export function caller(req: Request): Caller | null {
  const id = req.header("x-user-id")?.trim();
  if (!id) return null;
  const role = req.header("x-user-role")?.trim();
  return { id, role: role === "technician" || role === "supervisor" ? role : null };
}

export function requireCaller(req: Request): Caller {
  const c = caller(req);
  if (!c) throw new HttpError(401, "Sign in first: send the x-user-id header");
  return c;
}

export function requireRole(c: Caller, role: Role): void {
  if (c.role !== role) throw new HttpError(403, `Only a ${role} may do that`);
}

export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const message = result.error.issues
      .map((issue) => (issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message))
      .join("; ");
    throw new HttpError(400, message || "Invalid request");
  }
  return result.data;
}

export function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

// Writes run one at a time, so each check-then-change in a move, edit or delete sees the row as it is.
let tail: Promise<unknown> = Promise.resolve();
export function exclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = tail.then(task);
  tail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
