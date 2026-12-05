import type { Request } from 'express';
import type { z } from 'zod';

export class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Caller {
  id: string;
  role: 'technician' | 'supervisor' | null;
}

// Who is calling, from the x-user-id and x-user-role headers. Null when nobody is signed in.
export function callerOf(req: Request): Caller | null {
  const id = req.header('x-user-id')?.trim();
  if (!id) return null;
  const role = req.header('x-user-role')?.trim();
  return { id, role: role === 'technician' || role === 'supervisor' ? role : null };
}

export function requireCaller(req: Request): Caller {
  const caller = callerOf(req);
  if (!caller) throw new HttpError(401, 'sign in first: send your user name in x-user-id');
  return caller;
}

export function requireSupervisor(caller: Caller): void {
  if (caller.role !== 'supervisor') throw new HttpError(403, 'only a supervisor may do this');
}

export function parseWith<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
    throw new HttpError(400, `${where}${issue.message}`);
  }
  return result.data as z.output<S>;
}
