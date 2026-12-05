import type { Request } from "express";
import type { z } from "zod";
import { zodMessage } from "../shared/errors.ts";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const badRequest = (m: string) => new HttpError(400, m);
export const notFound = (m: string) => new HttpError(404, m);
export const conflict = (m: string) => new HttpError(409, m);

export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const input = body && typeof body === "object" ? body : {};
  const result = schema.safeParse(input);
  if (!result.success) throw badRequest(zodMessage(result.error));
  return result.data;
}

export interface Caller {
  userId: string | null;
  role: string | null;
}

export function caller(req: Request): Caller {
  const userId = req.header("x-user-id")?.trim() || null;
  const role = req.header("x-user-role")?.trim().toLowerCase() || null;
  return { userId, role };
}

export function requireUser(req: Request): string {
  const { userId } = caller(req);
  if (!userId) throw new HttpError(401, "Sign in first: the x-user-id header is missing");
  return userId;
}

export function requireChair(req: Request): string {
  const userId = requireUser(req);
  if (caller(req).role !== "chair") throw new HttpError(403, "Only the panel chair may do this");
  return userId;
}

/** Runs async work one piece at a time, so check-then-write rules cannot race. */
let chain: Promise<unknown> = Promise.resolve();
export function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function param(req: Request, name: string): string {
  const v = req.params[name];
  return Array.isArray(v) ? String(v[0]) : String(v ?? "");
}

export function isUniqueViolation(err: unknown): boolean {
  let e: unknown = err;
  for (let i = 0; i < 4 && e && typeof e === "object"; i++) {
    if ((e as { code?: string }).code === "23505") return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}
