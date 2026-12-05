import type { Request } from "express";
import type { ZodType } from "zod";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Who is calling, from the x-user-id and x-user-role headers. Null when no user is named.
export function caller(req: Request): { id: string; role: string | undefined } | null {
  const id = req.header("x-user-id")?.trim();
  if (!id) return null;
  return { id, role: req.header("x-user-role") };
}

export function requireUser(req: Request): { id: string; role: string | undefined } {
  const who = caller(req);
  if (!who) throw new ApiError(401, "say who you are with the x-user-id header");
  return who;
}

export function requireIt(req: Request): void {
  const who = requireUser(req);
  if (who.role !== "it") throw new ApiError(403, "only IT staff may do that");
}

export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue ? issue.path.map(String).join(".") : "";
    const message = issue ? issue.message : "invalid body";
    throw new ApiError(400, where ? `${where}: ${message}` : message);
  }
  return result.data;
}

export function queryText(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
}

export function queryInt(v: unknown, fallback: number, min: number, max: number, name: string): number {
  if (v === undefined) return fallback;
  if (typeof v !== "string" || !/^\d+$/.test(v)) throw new ApiError(400, `${name} must be a whole number`);
  const n = Number(v);
  if (n < min || n > max) throw new ApiError(400, `${name} is out of range`);
  return n;
}
