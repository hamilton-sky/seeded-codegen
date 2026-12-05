import type { Request } from 'express';
import { z } from 'zod';

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const badRequest = (message: string): HttpError => new HttpError(400, message);
export const unauthorized = (message: string): HttpError => new HttpError(401, message);
export const forbidden = (message: string): HttpError => new HttpError(403, message);
export const notFound = (message: string): HttpError => new HttpError(404, message);
export const conflict = (message: string): HttpError => new HttpError(409, message);

export interface Caller {
  userId: string | null;
  role: 'chair' | 'reviewer' | null;
}

export function readCaller(req: Request): Caller {
  const userId = req.get('x-user-id')?.trim() || null;
  const raw = req.get('x-user-role')?.trim().toLowerCase();
  const role = raw === 'chair' || raw === 'reviewer' ? raw : null;
  return { userId, role };
}

export function requireUser(caller: Caller): string {
  if (!caller.userId) throw unauthorized('Sign in to do this');
  return caller.userId;
}

export function requireChair(caller: Caller): void {
  requireUser(caller);
  if (caller.role !== 'chair') throw forbidden('Only the panel chair can do this');
}

export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const result = schema.safeParse(body ?? {});
  if (!result.success) throw badRequest(result.error.issues[0]?.message ?? 'Invalid request');
  return result.data as z.output<S>;
}
