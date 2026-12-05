import type { Request } from "express";
import type { z } from "zod";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Caller {
  id: string;
  role: string | null;
}

/** Who is calling, from the x-user-id and x-user-role headers. */
export function getCaller(req: Request): Caller | null {
  const id = req.header("x-user-id")?.trim();
  if (!id) return null;
  const role = req.header("x-user-role")?.trim().toLowerCase();
  return { id, role: role || null };
}

export function requireCaller(req: Request): Caller {
  const caller = getCaller(req);
  if (!caller) throw new HttpError(401, "Say who you are: the x-user-id header is missing");
  return caller;
}

export function requireRole(req: Request, ...roles: string[]): Caller {
  const caller = requireCaller(req);
  if (!caller.role || !roles.includes(caller.role)) {
    throw new HttpError(403, `Only ${roles.join(" or ")} may do this`);
  }
  return caller;
}

export function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((i) => (i.path.length ? `${i.path.map(String).join(".")}: ${i.message}` : i.message))
    .join("; ");
}

export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const result = schema.safeParse(body ?? {});
  if (!result.success) throw new HttpError(400, formatZodError(result.error));
  return result.data;
}
