import type { ZodType } from "zod";
import { HttpError } from "./errors.ts";

export function badRequest(message: string): HttpError {
  return new HttpError(400, message);
}

/** Checks a request body against a zod schema; a bad body is a 400 naming the first problem. */
export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue.path.length > 0 ? `${issue.path.map(String).join(".")}: ` : "";
    throw badRequest(where + issue.message);
  }
  return result.data;
}

/** A query parameter that may be given once. */
export function queryValue(raw: unknown, name: string): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "string") throw badRequest(`${name} must be given once`);
  return raw;
}

export function intParam(
  raw: string | undefined,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) throw badRequest(`${name} must be a whole number`);
  const n = Number(raw);
  if (n < min || n > max) throw badRequest(`${name} must be between ${min} and ${max}`);
  return n;
}
