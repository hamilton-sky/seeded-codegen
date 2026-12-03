import type { Request } from "express";
import type { z } from "zod";
import { ROLES, describeZodError } from "../shared/common.ts";
import type { Role } from "../shared/common.ts";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const badRequest = (message: string) => new HttpError(400, message);
export const forbidden = (message: string) => new HttpError(403, message);
export const notFound = (message: string) => new HttpError(404, message);
export const conflict = (message: string) => new HttpError(409, message);

export type Caller = { userId: string; role: Role | null };

/** Who is calling, from the x-user-id and x-user-role headers; null when nobody says. */
export function callerOf(req: Request): Caller | null {
  const userId = req.header("x-user-id")?.trim();
  if (!userId) return null;
  const raw = req.header("x-user-role")?.trim().toLowerCase() ?? "";
  const role = (ROLES as readonly string[]).includes(raw) ? (raw as Role) : null;
  return { userId, role };
}

export function requireCaller(req: Request): Caller {
  const caller = callerOf(req);
  if (!caller) throw new HttpError(401, "Say who you are: send the x-user-id header");
  return caller;
}

export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const result = schema.safeParse(body ?? {});
  if (!result.success) throw badRequest(describeZodError(result.error));
  return result.data;
}

/** A query parameter as one non-empty string, or undefined. */
export function queryValue(value: unknown): string | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t === "" ? undefined : t;
}

export function queryOneOf<T extends string>(value: unknown, allowed: readonly T[], name: string): T | undefined {
  const v = queryValue(value);
  if (v === undefined) return undefined;
  if (!(allowed as readonly string[]).includes(v)) {
    throw badRequest(`${name} must be one of ${allowed.join(", ")}`);
  }
  return v as T;
}

export function queryInt(value: unknown, fallback: number, min: number, max: number, name: string): number {
  const v = queryValue(value);
  if (v === undefined) return fallback;
  if (!/^\d+$/.test(v)) throw badRequest(`${name} must be a whole number`);
  const n = Number(v);
  if (n < min || n > max) throw badRequest(`${name} must be between ${min} and ${max}`);
  return n;
}

export function isUniqueViolation(err: unknown): boolean {
  let e: unknown = err;
  for (let i = 0; i < 4 && e && typeof e === "object"; i++) {
    if ((e as { code?: unknown }).code === "23505") return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}
