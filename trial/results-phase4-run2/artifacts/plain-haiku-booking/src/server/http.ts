import type { ZodType } from "zod";

// An error the API answers with its status and a JSON { error } body.
export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Checks a request body with a zod schema; a bad body is a 400.
export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    throw new HttpError(400, result.error.issues[0]?.message ?? "bad request");
  }
  return result.data;
}
