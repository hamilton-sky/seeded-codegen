import type { NextFunction, Request, Response } from "express";
import type { z } from "zod";
import { zodMessage } from "../shared/common.ts";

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

/** Parses a request body with a zod schema, or throws a 400. */
export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  const result = schema.safeParse(body);
  if (!result.success) throw badRequest(zodMessage(result.error));
  return result.data;
}

/** Only IT staff: 401 without a user, 403 for anyone else. */
export function requireIt(req: Request, _res: Response, next: NextFunction): void {
  const user = req.header("x-user-id")?.trim();
  if (!user) return next(new HttpError(401, "Sign in first: send your user name in x-user-id"));
  if (req.header("x-user-role")?.trim().toLowerCase() !== "it") {
    return next(new HttpError(403, "Only IT staff may do this"));
  }
  next();
}

export function param(req: Request, name: string): string {
  const v = req.params[name];
  return typeof v === "string" ? v : "";
}

export function queryString(req: Request, name: string): string | undefined {
  const v = (req.query as Record<string, unknown>)[name];
  if (typeof v === "string") return v;
  if (Array.isArray(v) && typeof v[0] === "string") return v[0];
  return undefined;
}
