import type { Request } from 'express';
import { z } from 'zod';
import { parseZoned } from '../shared/time.ts';

// An error with the HTTP status the app answers with. The message goes under `error`.
export class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type Role = 'reception' | 'practitioner' | 'manager';

export interface Caller {
  userId: string;
  role: Role;
}

// 401 when no user name was sent, 403 when the role may not do this.
export function requireCaller(req: Request, roles: readonly Role[]): Caller {
  const userId = req.get('x-user-id')?.trim() ?? '';
  if (userId === '') throw new HttpError(401, 'say who you are with the x-user-id header');
  const role = (req.get('x-user-role')?.trim() ?? '') as Role;
  if (!roles.includes(role)) throw new HttpError(403, `only ${roles.join(' or ')} may do this`);
  return { userId, role };
}

export function zodMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return 'invalid input';
  const where = issue.path.map(String).join('.');
  return where ? `${where}: ${issue.message}` : issue.message;
}

export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const result = schema.safeParse(body);
  if (!result.success) throw new HttpError(400, zodMessage(result.error));
  return result.data as z.output<T>;
}

export function queryText(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function wholeNumber(value: unknown, fallback: number, min: number, max: number, name: string): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw new HttpError(400, `${name} must be a whole number`);
  }
  const n = Number(value);
  if (n < min || n > max) throw new HttpError(400, `${name} must be between ${min} and ${max}`);
  return n;
}

export function parseListQuery(query: Record<string, unknown>): { limit: number; offset: number } {
  return {
    limit: wholeNumber(query.limit, 20, 1, 500, 'limit'),
    offset: wholeNumber(query.offset, 0, 0, Number.MAX_SAFE_INTEGER, 'offset'),
  };
}

export function queryZonedDate(query: Record<string, unknown>, name: string): Date | undefined {
  const text = queryText(query[name]);
  if (text === undefined) return undefined;
  const date = parseZoned(text);
  if (!date) throw new HttpError(400, `${name} must be a date-time with a time zone`);
  return date;
}
