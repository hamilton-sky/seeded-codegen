import type { Request } from 'express';
import { z } from 'zod';

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const badRequest = (message: string) => new HttpError(400, message);
export const unauthorized = (message: string) => new HttpError(401, message);
export const forbidden = (message: string) => new HttpError(403, message);
export const notFound = (message: string) => new HttpError(404, message);
export const conflict = (message: string) => new HttpError(409, message);

export type Role = 'manager' | 'finance';

export interface Caller {
  id: string | null;
  role: Role | null;
}

/** Query strings as Express gives them, one value per key. */
export type Query = Record<string, string | undefined>;

export function caller(req: Request): Caller {
  const id = req.header('x-user-id')?.trim() || null;
  const raw = req.header('x-user-role')?.trim();
  const role: Role | null = raw === 'manager' || raw === 'finance' ? raw : null;
  return { id, role };
}

export function requireUser(req: Request): string {
  const { id } = caller(req);
  if (!id) throw unauthorized('sign in: send an x-user-id header');
  return id;
}

export function requireRole(req: Request, role: Role): string {
  const id = requireUser(req);
  if (caller(req).role !== role) throw forbidden(`only ${role} may do this`);
  return id;
}

export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue.path.map(String).join('.');
    throw badRequest(field ? `${field}: ${issue.message}` : issue.message);
  }
  return result.data as z.output<S>;
}
