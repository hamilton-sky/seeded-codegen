import type { Request } from "express";
import { z } from "zod";

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const roles = ["reception", "practitioner", "manager"] as const;
export type Role = (typeof roles)[number];

function header(req: Request, name: string): string | undefined {
  const value = req.get(name)?.trim();
  return value ? value : undefined;
}

// The caller must say who they are (401). With `allowed`, their role must be one of those (403).
export function requireUser(req: Request, allowed?: readonly Role[]): string {
  const userId = header(req, "x-user-id");
  if (!userId) throw new HttpError(401, "say who you are with the x-user-id header");
  if (allowed) {
    const role = header(req, "x-user-role");
    if (!role || !allowed.includes(role as Role)) {
      throw new HttpError(403, `this needs the role ${allowed.join(" or ")}`);
    }
  }
  return userId;
}

export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const result = schema.safeParse(body);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue && issue.path.length > 0 ? `${issue.path.join(".")} ` : "";
    throw new HttpError(400, `${where}${issue?.message ?? "invalid body"}`);
  }
  return result.data as z.output<S>;
}

export function queryString(req: Request, name: string): string | undefined {
  const value = req.query[name];
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new HttpError(400, `${name} must be given once`);
  return value;
}

function whole(raw: string | undefined, min: number, max: number, name: string): number | undefined {
  if (raw === undefined) return undefined;
  if (!/^\d+$/.test(raw)) throw new HttpError(400, `${name} must be a whole number`);
  const n = Number(raw);
  if (n < min || n > max) throw new HttpError(400, `${name} is out of range`);
  return n;
}

export function paging(req: Request): { limit: number; offset: number } {
  const limit = whole(queryString(req, "limit"), 1, 500, "limit") ?? 20;
  const offset = whole(queryString(req, "offset"), 0, Number.MAX_SAFE_INTEGER, "offset") ?? 0;
  return { limit, offset };
}
