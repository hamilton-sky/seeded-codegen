import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';

export class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue && issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
    throw new HttpError(400, `${where}${issue?.message ?? 'Invalid body'}`);
  }
  return result.data as z.output<T>;
}

export function queryText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text === '' ? undefined : text;
}

export function intQuery(value: unknown, name: string, fallback: number, min: number, max: number): number {
  const text = queryText(value);
  if (text === undefined) return fallback;
  if (!/^\d+$/.test(text)) throw new HttpError(400, `${name} must be a whole number`);
  const n = Number(text);
  if (n < min || n > max) throw new HttpError(400, `${name} must be between ${min} and ${max}`);
  return n;
}

export function errorHandler(err: unknown, _req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  // Body-parser errors (malformed JSON, too large) carry their own 4xx status.
  const e = err as { status?: unknown; message?: unknown } | null;
  if (e && typeof e.status === 'number' && e.status >= 400 && e.status < 500) {
    res.status(e.status).json({ error: typeof e.message === 'string' ? e.message : 'Bad request' });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
}
