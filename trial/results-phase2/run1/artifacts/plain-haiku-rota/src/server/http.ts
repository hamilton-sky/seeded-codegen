import type { Request } from "express";
import type { z } from "zod";

/** An error the API answers with `status` and `{ "error": message }`. */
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
export const forbidden = (message: string) => new HttpError(403, message);

export type Caller = { userId: string; coordinator: boolean };

/** Who is calling, from `x-user-id` and `x-user-role`. Null when nobody says who they are. */
export function callerOf(req: Request): Caller | null {
  const userId = req.get("x-user-id")?.trim();
  if (!userId) return null;
  return { userId, coordinator: req.get("x-user-role") === "coordinator" };
}

export function requireCaller(req: Request): Caller {
  const caller = callerOf(req);
  if (!caller) throw new HttpError(401, "sign in with a user name (x-user-id) first");
  return caller;
}

export function requireCoordinator(req: Request): Caller {
  const caller = requireCaller(req);
  if (!caller.coordinator) throw forbidden("only a coordinator may do this");
  return caller;
}

/** Checks a request body against a zod schema; a bad body is a 400 with the first problem. */
export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue && issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
    throw badRequest(`${where}${issue?.message ?? "invalid body"}`);
  }
  return result.data;
}

/** A query parameter as one string, or undefined when absent. Repeated values are refused. */
export function queryString(value: unknown, name: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw badRequest(`${name} takes one value`);
  return value;
}
