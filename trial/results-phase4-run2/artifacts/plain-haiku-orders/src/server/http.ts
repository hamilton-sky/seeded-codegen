import type { ZodType } from "zod";

// An error with an HTTP status; the error handler in app.ts turns it into { "error": message }.
export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function notFound(what: string): HttpError {
  return new HttpError(404, `not found: ${what}`);
}

export function badRequest(message: string): HttpError {
  return new HttpError(400, `bad request: ${message}`);
}

export function conflict(message: string): HttpError {
  return new HttpError(409, `conflict: ${message}`);
}

// Checks a request body against a shared zod schema; bad input is a 400.
export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => (issue.path.length > 0 ? `${issue.path.map(String).join(".")}: ` : "") + issue.message)
      .join("; ");
    throw badRequest(detail);
  }
  return result.data;
}
