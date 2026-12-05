import type { Request } from 'express';
import type { ZodType } from 'zod';
import { isIsoDay } from '../shared/dates.ts';

/** An error the API answers with: its status and a message under `error`. */
export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Caller {
  id: string;
  role: string | null;
}

function header(req: Request, name: string): string | null {
  const value = req.get(name)?.trim();
  return value ? value : null;
}

export function callerOf(req: Request): Caller | null {
  const id = header(req, 'x-user-id');
  if (!id) return null;
  const role = header(req, 'x-user-role');
  return { id, role: role ? role.toLowerCase() : null };
}

export function requireCaller(req: Request): Caller {
  const caller = callerOf(req);
  if (!caller) throw new HttpError(401, 'Say who you are with the x-user-id header');
  return caller;
}

export function requireRole(caller: Caller, role: string): void {
  if (caller.role !== role) throw new HttpError(403, `Only ${role} can do this`);
}

export function forbid(message: string): HttpError {
  return new HttpError(403, message);
}

export function parseBody<O>(schema: ZodType<O>, body: unknown): O {
  const result = schema.safeParse(body);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
    throw new HttpError(400, `${where}${issue.message}`);
  }
  return result.data;
}

export function queryText(req: Request, key: string): string | undefined {
  const value = req.query[key];
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string') throw new HttpError(400, `${key} must be given once`);
  return value;
}

export function queryEnum<T extends string>(req: Request, key: string, allowed: readonly T[]): T | undefined {
  const value = queryText(req, key);
  if (value === undefined) return undefined;
  if (!(allowed as readonly string[]).includes(value)) {
    throw new HttpError(400, `${key} must be one of ${allowed.join(', ')}`);
  }
  return value as T;
}

export function queryNumber(req: Request, key: string): number | undefined {
  const value = queryText(req, key);
  if (value === undefined) return undefined;
  if (!/^-?\d+(\.\d+)?$/.test(value)) throw new HttpError(400, `${key} must be a number`);
  return Number(value);
}

export function queryInt(req: Request, key: string, fallback: number, min: number, max: number): number {
  const value = queryNumber(req, key);
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new HttpError(400, `${key} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

export function queryDay(req: Request, key: string): string | undefined {
  const value = queryText(req, key);
  if (value === undefined) return undefined;
  if (!isIsoDay(value)) throw new HttpError(400, `${key} must be a day as YYYY-MM-DD`);
  return value;
}
