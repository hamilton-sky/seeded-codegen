import type { Request } from "express";
import type { ZodType } from "zod";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const badRequest = (message: string) => new ApiError(400, message);
export const unauthorized = () => new ApiError(401, "sign in first (x-user-id header)");
export const forbidden = (message: string) => new ApiError(403, message);
export const notFound = (message: string) => new ApiError(404, message);
export const conflict = (message: string) => new ApiError(409, message);

/** Who is calling, from the x-user-id and x-user-role headers. */
export function caller(req: Request): { userId: string | null; coordinator: boolean } {
  const raw = req.headers["x-user-id"];
  const userId = typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null;
  const role = req.headers["x-user-role"];
  const coordinator =
    userId !== null && typeof role === "string" && role.trim().toLowerCase() === "coordinator";
  return { userId, coordinator };
}

export function requireUser(req: Request): string {
  const { userId } = caller(req);
  if (userId === null) throw unauthorized();
  return userId;
}

export function requireCoordinator(req: Request): string {
  const userId = requireUser(req);
  if (!caller(req).coordinator) throw forbidden("only coordinators can do that");
  return userId;
}

export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue && issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
    throw badRequest(where + (issue ? issue.message : "invalid body"));
  }
  return result.data;
}

/** A query parameter that takes one text value; empty counts as absent. */
export function queryText(value: unknown, name: string): string | undefined {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string") throw badRequest(`${name} takes a single value`);
  return value;
}

export function queryInt(value: unknown, name: string): number | undefined {
  const text = queryText(value, name);
  if (text === undefined) return undefined;
  if (!/^-?\d+$/.test(text)) throw badRequest(`${name} must be a whole number`);
  return Number(text);
}

// Writes run one at a time, so checks and inserts cannot interleave.
let queue: Promise<void> = Promise.resolve();

export function serialize<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
