import type { Request } from "express";
import type { z } from "zod";

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function actor(req: Request): { id: string | null; isIt: boolean } {
  const id = req.get("x-user-id")?.trim() || null;
  return { id, isIt: req.get("x-user-role") === "it" };
}

export function requireUser(req: Request): string {
  const { id } = actor(req);
  if (!id) throw new ApiError(401, "say who you are with the x-user-id header");
  return id;
}

export function requireIt(req: Request): void {
  requireUser(req);
  if (!actor(req).isIt) throw new ApiError(403, "only IT staff can do this");
}

export function parseWith<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue.path.join(".");
    throw new ApiError(400, where ? `${where}: ${issue.message}` : issue.message);
  }
  return result.data;
}
