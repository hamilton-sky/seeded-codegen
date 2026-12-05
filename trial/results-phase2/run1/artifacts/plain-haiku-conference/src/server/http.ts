import type { ZodError, ZodType } from "zod";

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const badRequest = (message: string) => new HttpError(400, message);
export const conflict = (message: string) => new HttpError(409, message);
export const notFound = (message: string) => new HttpError(404, message);

export function firstIssue(error: ZodError): string {
  const issue = error.issues[0];
  const path = issue.path.map(String).join(".");
  return path ? `${path}: ${issue.message}` : issue.message;
}

/** Checks a request body with a zod schema; a bad body is a 400. */
export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  if (body !== undefined && (typeof body !== "object" || body === null || Array.isArray(body))) {
    throw badRequest("Body must be a JSON object");
  }
  const result = schema.safeParse(body ?? {});
  if (!result.success) throw badRequest(firstIssue(result.error));
  return result.data;
}

export function queryString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function queryList(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string");
  return [];
}

export const MAX_LIMIT = 500;
export const DEFAULT_LIMIT = 20;

/** Reads limit (1 to 500, default 20) and offset (0 or more, default 0). */
export function paging(query: Record<string, unknown>): { limit: number; offset: number } {
  const limit = whole(queryString(query.limit), DEFAULT_LIMIT, "limit");
  const offset = whole(queryString(query.offset), 0, "offset");
  if (limit < 1 || limit > MAX_LIMIT) throw badRequest(`limit must be 1 to ${MAX_LIMIT}`);
  return { limit, offset };
}

function whole(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) throw badRequest(`${name} must be a whole number`);
  return Number(raw);
}

/** A zoned date-time from a query parameter. */
export function zonedQuery(name: string, raw: string): Date {
  const date = new Date(raw);
  if (!/(Z|[+-]\d{2}:\d{2})$/i.test(raw) || Number.isNaN(date.getTime())) {
    throw badRequest(`${name} must be a date and time with a zone, like 2031-09-15T09:30:00Z`);
  }
  return date;
}
